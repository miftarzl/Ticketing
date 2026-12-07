package services

import (
	"crypto/tls"
	"errors"
	"fmt"
	"net/smtp"
	"strings"
	"ticketing-backend/internal/config"
)

func MailConfigured(cfg config.Config) bool {
	return cfg.MailUser != "" && cfg.MailPass != ""
}

func SendPlainEmail(cfg config.Config, to, subject, textBody, htmlBody string) error {
	if !MailConfigured(cfg) {
		return errors.New("email belum diatur di server")
	}
	boundary := "tmii_boundary_2026"
	var msg strings.Builder
	msg.WriteString(fmt.Sprintf("From: TMII Tiket <%s>\r\n", cfg.MailUser))
	msg.WriteString(fmt.Sprintf("To: %s\r\n", to))
	msg.WriteString(fmt.Sprintf("Subject: %s\r\n", subject))
	msg.WriteString("MIME-Version: 1.0\r\n")
	msg.WriteString(fmt.Sprintf("Content-Type: multipart/alternative; boundary=%q\r\n\r\n", boundary))

	msg.WriteString(fmt.Sprintf("--%s\r\n", boundary))
	msg.WriteString("Content-Type: text/plain; charset=utf-8\r\n\r\n")
	msg.WriteString(textBody + "\r\n\r\n")

	if htmlBody != "" {
		msg.WriteString(fmt.Sprintf("--%s\r\n", boundary))
		msg.WriteString("Content-Type: text/html; charset=utf-8\r\n\r\n")
		msg.WriteString(htmlBody + "\r\n\r\n")
	}
	msg.WriteString(fmt.Sprintf("--%s--\r\n", boundary))

	addr := fmt.Sprintf("%s:%d", cfg.MailHost, cfg.MailPort)
	auth := smtp.PlainAuth("", cfg.MailUser, cfg.MailPass, cfg.MailHost)

	if cfg.MailPort == 465 {
		conn, err := tls.Dial("tcp", addr, &tls.Config{ServerName: cfg.MailHost})
		if err != nil {
			return err
		}
		client, err := smtp.NewClient(conn, cfg.MailHost)
		if err != nil {
			return err
		}
		defer client.Close()
		if err := client.Auth(auth); err != nil {
			return err
		}
		if err := client.Mail(cfg.MailUser); err != nil {
			return err
		}
		if err := client.Rcpt(to); err != nil {
			return err
		}
		w, err := client.Data()
		if err != nil {
			return err
		}
		if _, err := w.Write([]byte(msg.String())); err != nil {
			return err
		}
		if err := w.Close(); err != nil {
			return err
		}
		return client.Quit()
	}

	return smtp.SendMail(addr, auth, cfg.MailUser, []string{to}, []byte(msg.String()))
}

func SendTicketEmail(cfg config.Config, order map[string]any) error {
	buyer, _ := order["buyer"].(map[string]any)
	to := Str(buyer["email"])
	if to == "" {
		return errors.New("email pemesan kosong")
	}
	code := Str(order["code"])
	date := Str(order["date"])
	ticket, _ := order["ticket"].(map[string]any)
	scanCode := Str(ticket["scanCode"])
	link := fmt.Sprintf("%s/e-ticket?kode=%s", cfg.FrontendURL, code)

	textBody := fmt.Sprintf(
		"Halo %s,\n\nPembayaran untuk pesanan %s telah berhasil.\nTanggal kunjungan: %s\nKode pindai cadangan: %s\n\nBuka e-tiket dan QR code Anda di:\n%s\n\nTerima kasih,\nTMII Tiket",
		Str(buyer["name"]), code, date, scanCode, link,
	)
	htmlBody := fmt.Sprintf(
		`<div style="font-family:sans-serif;max-width:560px;line-height:1.5">
			<h2 style="color:#14532d">E-Tiket TMII Anda Sudah Siap</h2>
			<p>Halo <strong>%s</strong>,</p>
			<p>Pembayaran untuk pesanan <strong>%s</strong> telah lunas.</p>
			<ul>
				<li>Tanggal kunjungan: <strong>%s</strong></li>
				<li>Kode pindai cadangan: <strong>%s</strong></li>
			</ul>
			<p><a href="%s" style="display:inline-block;padding:10px 18px;background:#14532d;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">Buka E-Tiket</a></p>
			<p style="color:#667168;font-size:13px">Tunjukkan QR code di e-tiket saat memasuki gerbang TMII.</p>
		</div>`,
		Str(buyer["name"]), code, date, scanCode, link,
	)
	return SendPlainEmail(cfg, to, "E-Tiket TMII "+code, textBody, htmlBody)
}
