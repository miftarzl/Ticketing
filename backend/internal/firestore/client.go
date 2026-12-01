package firestore

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

var ErrNotFound = errors.New("document not found")
var ErrConflict = errors.New("document conflict")

type serviceAccount struct {
	ProjectID   string `json:"project_id"`
	PrivateKey  string `json:"private_key"`
	ClientEmail string `json:"client_email"`
	TokenURI    string `json:"token_uri"`
}

type Client struct {
	projectID  string
	apiKey     string
	sa         *serviceAccount
	rsaKey     *rsa.PrivateKey
	httpClient *http.Client

	mu          sync.Mutex
	accessToken string
	tokenExpiry time.Time
}

type Doc struct {
	ID         string
	Name       string
	Data       map[string]any
	UpdateTime string
}

func NewClient(projectID, apiKey, credentialsFile string) (*Client, error) {
	c := &Client{
		projectID:  strings.TrimSpace(projectID),
		apiKey:     strings.TrimSpace(apiKey),
		httpClient: &http.Client{Timeout: 15 * time.Second},
	}

	if credentialsFile != "" {
		raw, err := os.ReadFile(credentialsFile)
		if err != nil {
			return nil, fmt.Errorf("gagal membaca file service account %s: %w", credentialsFile, err)
		}
		var sa serviceAccount
		if err := json.Unmarshal(raw, &sa); err != nil {
			return nil, fmt.Errorf("format JSON service account tidak valid: %w", err)
		}
		block, _ := pem.Decode([]byte(sa.PrivateKey))
		if block == nil {
			return nil, errors.New("private_key pada service account tidak valid")
		}
		key, err := x509.ParsePKCS8PrivateKey(block.Bytes)
		if err != nil {
			return nil, fmt.Errorf("gagal parse private key service account: %w", err)
		}
		rsaKey, ok := key.(*rsa.PrivateKey)
		if !ok {
			return nil, errors.New("private key service account bukan RSA")
		}
		if c.projectID == "" {
			c.projectID = sa.ProjectID
		}
		if sa.TokenURI == "" {
			sa.TokenURI = "https://oauth2.googleapis.com/token"
		}
		c.sa = &sa
		c.rsaKey = rsaKey
	}

	if c.projectID == "" {
		return nil, errors.New("FIREBASE_PROJECT_ID belum diatur")
	}
	return c, nil
}

func (c *Client) HasServiceAccount() bool {
	return c.sa != nil && c.rsaKey != nil
}

func (c *Client) baseDocPath() string {
	return fmt.Sprintf("projects/%s/databases/(default)/documents", c.projectID)
}

func (c *Client) baseURL() string {
	return "https://firestore.googleapis.com/v1/" + c.baseDocPath()
}

func (c *Client) docURL(collection, id string) string {
	return fmt.Sprintf("%s/%s/%s", c.baseURL(), url.PathEscape(collection), url.PathEscape(id))
}

func (c *Client) getAccessToken(ctx context.Context) (string, error) {
	if c.sa == nil || c.rsaKey == nil {
		return "", nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.accessToken != "" && time.Now().Add(60*time.Second).Before(c.tokenExpiry) {
		return c.accessToken, nil
	}

	now := time.Now()
	header, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT"})
	claims, _ := json.Marshal(map[string]any{
		"iss":   c.sa.ClientEmail,
		"scope": "https://www.googleapis.com/auth/datastore",
		"aud":   c.sa.TokenURI,
		"iat":   now.Unix(),
		"exp":   now.Add(55 * time.Minute).Unix(),
	})

	enc := base64.RawURLEncoding
	unsigned := enc.EncodeToString(header) + "." + enc.EncodeToString(claims)
	sum := sha256.Sum256([]byte(unsigned))
	sig, err := rsa.SignPKCS1v15(rand.Reader, c.rsaKey, crypto.SHA256, sum[:])
	if err != nil {
		return "", err
	}
	assertion := unsigned + "." + enc.EncodeToString(sig)

	form := url.Values{}
	form.Set("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer")
	form.Set("assertion", assertion)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.sa.TokenURI, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("oauth2 token error (%d): %s", resp.StatusCode, string(body))
	}

	var parsed struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", err
	}
	c.accessToken = parsed.AccessToken
	c.tokenExpiry = now.Add(time.Duration(parsed.ExpiresIn) * time.Second)
	return c.accessToken, nil
}

func (c *Client) doRequest(ctx context.Context, method, rawURL string, payload any) ([]byte, int, error) {
	if c.apiKey != "" && !c.HasServiceAccount() {
		sep := "?"
		if strings.Contains(rawURL, "?") {
			sep = "&"
		}
		rawURL += sep + "key=" + url.QueryEscape(c.apiKey)
	}

	var bodyReader io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			return nil, 0, err
		}
		bodyReader = bytes.NewReader(b)
	}

	req, err := http.NewRequestWithContext(ctx, method, rawURL, bodyReader)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Content-Type", "application/json")

	if tok, err := c.getAccessToken(ctx); err != nil {
		return nil, 0, err
	} else if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	return data, resp.StatusCode, err
}

func (c *Client) Ping(ctx context.Context) error {
	_, status, err := c.doRequest(ctx, http.MethodGet, fmt.Sprintf("%s/settings?pageSize=1", c.baseURL()), nil)
	if err != nil {
		return err
	}
	if status == http.StatusUnauthorized || status == http.StatusForbidden {
		return fmt.Errorf("Firestore menolak akses (%d). Tambahkan FIREBASE_CREDENTIALS_FILE (Service Account JSON) di backend/.env", status)
	}
	if status >= 400 {
		return fmt.Errorf("Firestore status %d", status)
	}
	return nil
}

type rawDoc struct {
	Name       string         `json:"name"`
	Fields     map[string]any `json:"fields"`
	UpdateTime string         `json:"updateTime"`
}

func docIDFromName(name string) string {
	parts := strings.Split(name, "/")
	if len(parts) == 0 {
		return ""
	}
	return parts[len(parts)-1]
}

func (c *Client) GetDoc(ctx context.Context, collection, id string) (*Doc, error) {
	body, status, err := c.doRequest(ctx, http.MethodGet, c.docURL(collection, id), nil)
	if err != nil {
		return nil, err
	}
	if status == http.StatusNotFound {
		return nil, ErrNotFound
	}
	if status >= 400 {
		return nil, fmt.Errorf("firestore get %s/%s (%d): %s", collection, id, status, string(body))
	}
	var rd rawDoc
	if err := json.Unmarshal(body, &rd); err != nil {
		return nil, err
	}
	return &Doc{
		ID:         docIDFromName(rd.Name),
		Name:       rd.Name,
		Data:       decodeFields(rd.Fields),
		UpdateTime: rd.UpdateTime,
	}, nil
}

func (c *Client) SetDoc(ctx context.Context, collection, id string, data map[string]any) error {
	payload := map[string]any{"fields": encodeFields(data)}
	body, status, err := c.doRequest(ctx, http.MethodPatch, c.docURL(collection, id), payload)
	if err != nil {
		return err
	}
	if status >= 400 {
		return fmt.Errorf("firestore set %s/%s (%d): %s", collection, id, status, string(body))
	}
	return nil
}

func (c *Client) CreateDoc(ctx context.Context, collection, id string, data map[string]any) error {
	u := c.docURL(collection, id) + "?currentDocument.exists=false"
	payload := map[string]any{"fields": encodeFields(data)}
	body, status, err := c.doRequest(ctx, http.MethodPatch, u, payload)
	if err != nil {
		return err
	}
	if status == http.StatusConflict || status == http.StatusPreconditionFailed {
		return ErrConflict
	}
	if status >= 400 {
		return fmt.Errorf("firestore create %s/%s (%d): %s", collection, id, status, string(body))
	}
	return nil
}

func (c *Client) AddDoc(ctx context.Context, collection string, data map[string]any) (string, error) {
	u := fmt.Sprintf("%s/%s", c.baseURL(), url.PathEscape(collection))
	payload := map[string]any{"fields": encodeFields(data)}
	body, status, err := c.doRequest(ctx, http.MethodPost, u, payload)
	if err != nil {
		return "", err
	}
	if status >= 400 {
		return "", fmt.Errorf("firestore add %s (%d): %s", collection, status, string(body))
	}
	var rd rawDoc
	if err := json.Unmarshal(body, &rd); err != nil {
		return "", err
	}
	return docIDFromName(rd.Name), nil
}

func (c *Client) DeleteDoc(ctx context.Context, collection, id string) error {
	body, status, err := c.doRequest(ctx, http.MethodDelete, c.docURL(collection, id), nil)
	if err != nil {
		return err
	}
	if status == http.StatusNotFound {
		return ErrNotFound
	}
	if status >= 400 {
		return fmt.Errorf("firestore delete %s/%s (%d): %s", collection, id, status, string(body))
	}
	return nil
}

func (c *Client) ListDocs(ctx context.Context, collection string) ([]Doc, error) {
	var docs []Doc
	pageToken := ""
	for {
		u := fmt.Sprintf("%s/%s?pageSize=500", c.baseURL(), url.PathEscape(collection))
		if pageToken != "" {
			u += "&pageToken=" + url.QueryEscape(pageToken)
		}
		body, status, err := c.doRequest(ctx, http.MethodGet, u, nil)
		if err != nil {
			return nil, err
		}
		if status >= 400 {
			return nil, fmt.Errorf("firestore list %s (%d): %s", collection, status, string(body))
		}
		var resp struct {
			Documents     []rawDoc `json:"documents"`
			NextPageToken string   `json:"nextPageToken"`
		}
		if err := json.Unmarshal(body, &resp); err != nil {
			return nil, err
		}
		for _, rd := range resp.Documents {
			docs = append(docs, Doc{
				ID:         docIDFromName(rd.Name),
				Name:       rd.Name,
				Data:       decodeFields(rd.Fields),
				UpdateTime: rd.UpdateTime,
			})
		}
		if resp.NextPageToken == "" {
			break
		}
		pageToken = resp.NextPageToken
	}
	return docs, nil
}

// UpdateIfUnchanged atomically updates fields only if updateTime matches,
// preventing race conditions when two gate scanners redeem the same ticket simultaneously.
func (c *Client) UpdateIfUnchanged(ctx context.Context, collection, id, updateTime string, fields map[string]any) error {
	if updateTime == "" {
		return ErrConflict
	}
	var fieldPaths []string
	for k := range fields {
		fieldPaths = append(fieldPaths, k)
	}
	commitURL := fmt.Sprintf("https://firestore.googleapis.com/v1/%s:commit", strings.TrimSuffix(c.baseDocPath(), "/documents"))
	docPath := fmt.Sprintf("%s/%s/%s", c.baseDocPath(), collection, id)
	payload := map[string]any{
		"writes": []map[string]any{
			{
				"update": map[string]any{
					"name":   docPath,
					"fields": encodeFields(fields),
				},
				"updateMask": map[string]any{
					"fieldPaths": fieldPaths,
				},
				"currentDocument": map[string]any{
					"updateTime": updateTime,
				},
			},
		},
	}
	body, status, err := c.doRequest(ctx, http.MethodPost, commitURL, payload)
	if err != nil {
		return err
	}
	if status == http.StatusConflict || status == http.StatusPreconditionFailed {
		return ErrConflict
	}
	if status >= 400 {
		return fmt.Errorf("firestore commit %s/%s (%d): %s", collection, id, status, string(body))
	}
	return nil
}

// ---------- Value encoding / decoding ----------

func encodeFields(m map[string]any) map[string]any {
	out := make(map[string]any, len(m))
	for k, v := range m {
		out[k] = encodeValue(v)
	}
	return out
}

func encodeValue(v any) map[string]any {
	if v == nil {
		return map[string]any{"nullValue": nil}
	}
	switch val := v.(type) {
	case string:
		return map[string]any{"stringValue": val}
	case bool:
		return map[string]any{"booleanValue": val}
	case int:
		return map[string]any{"integerValue": strconv.Itoa(val)}
	case int64:
		return map[string]any{"integerValue": strconv.FormatInt(val, 10)}
	case float64:
		if val == float64(int64(val)) {
			return map[string]any{"integerValue": strconv.FormatInt(int64(val), 10)}
		}
		return map[string]any{"doubleValue": val}
	case time.Time:
		return map[string]any{"timestampValue": val.UTC().Format(time.RFC3339Nano)}
	case map[string]any:
		return map[string]any{"mapValue": map[string]any{"fields": encodeFields(val)}}
	case []string:
		arr := make([]any, len(val))
		for i, s := range val {
			arr[i] = map[string]any{"stringValue": s}
		}
		return map[string]any{"arrayValue": map[string]any{"values": arr}}
	case []map[string]any:
		arr := make([]any, len(val))
		for i, item := range val {
			arr[i] = encodeValue(item)
		}
		return map[string]any{"arrayValue": map[string]any{"values": arr}}
	case []any:
		arr := make([]any, len(val))
		for i, item := range val {
			arr[i] = encodeValue(item)
		}
		return map[string]any{"arrayValue": map[string]any{"values": arr}}
	default:
		b, err := json.Marshal(val)
		if err != nil {
			return map[string]any{"stringValue": fmt.Sprintf("%v", val)}
		}
		var generic any
		if err := json.Unmarshal(b, &generic); err == nil {
			switch g := generic.(type) {
			case map[string]any, []any, string, bool, float64, nil:
				return encodeValue(g)
			}
		}
		return map[string]any{"stringValue": string(b)}
	}
}

func decodeFields(fields map[string]any) map[string]any {
	out := make(map[string]any, len(fields))
	for k, raw := range fields {
		if mv, ok := raw.(map[string]any); ok {
			out[k] = decodeValue(mv)
		}
	}
	return out
}

func decodeValue(mv map[string]any) any {
	if _, ok := mv["nullValue"]; ok {
		return nil
	}
	if v, ok := mv["stringValue"]; ok {
		return v
	}
	if v, ok := mv["booleanValue"]; ok {
		return v
	}
	if v, ok := mv["integerValue"]; ok {
		if s, ok := v.(string); ok {
			if n, err := strconv.ParseInt(s, 10, 64); err == nil {
				return int(n)
			}
		}
		return v
	}
	if v, ok := mv["doubleValue"]; ok {
		return v
	}
	if v, ok := mv["timestampValue"]; ok {
		return v
	}
	if v, ok := mv["mapValue"].(map[string]any); ok {
		if f, ok := v["fields"].(map[string]any); ok {
			return decodeFields(f)
		}
		return map[string]any{}
	}
	if v, ok := mv["arrayValue"].(map[string]any); ok {
		vals, _ := v["values"].([]any)
		out := make([]any, 0, len(vals))
		for _, item := range vals {
			if itemMap, ok := item.(map[string]any); ok {
				out = append(out, decodeValue(itemMap))
			}
		}
		return out
	}
	return nil
}
