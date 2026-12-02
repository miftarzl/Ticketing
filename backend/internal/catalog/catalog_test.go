package catalog

import "testing"

func TestTicketByIDAndPermissions(t *testing.T) {
	if _, ok := TicketByID("tidak-ada"); ok {
		t.Fatal("expected missing ticket to return false")
	}
	pkg, ok := TicketByID("paket-keluarga")
	if !ok || pkg.Price <= 0 || pkg.Category != "paket" {
		t.Fatalf("unexpected paket-keluarga: %+v, ok=%v", pkg, ok)
	}
	keys := AllPermissionKeys()
	if len(keys) != len(PermissionCatalog) || len(keys) == 0 {
		t.Fatalf("unexpected permission keys count: %d", len(keys))
	}
}
