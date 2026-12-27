package deployer

import (
	"path/filepath"
	"surn/internal/auth"
	"surn/internal/store"
	"testing"
)

func TestGitCredentialsMatchHTTPSOrigin(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "surn.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	d := New(st, nil, nil, dir, Usual)
	origin := "https://git.example.org:8443"
	sealed, err := auth.Seal(dir, "git:gitea:"+origin, []byte("sample"))
	if err != nil {
		t.Fatal(err)
	}
	if err = st.AddGitConnection(t.Context(), store.GitConnection{Provider: "gitea", Origin: origin, Account: "ada", SealedToken: sealed}); err != nil {
		t.Fatal(err)
	}
	if user, token := d.gitCredentials(t.Context(), origin+"/ada/repo.git"); user != "ada" || token != "sample" {
		t.Fatal("expected matching account")
	}
	for _, repo := range []string{"http://git.example.org:8443/a", "https://git.example.org/a", "https://other.git.example.org:8443/a", "https://user@git.example.org:8443/a"} {
		if _, token := d.gitCredentials(t.Context(), repo); token != "" {
			t.Errorf("unexpected credentials for %s", repo)
		}
	}
}
