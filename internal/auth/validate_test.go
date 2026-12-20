package auth

import (
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"

	"surn/internal/problem"
)

const goodPassword = "Istanbul2026!"

func validForm() Registration {
	return Registration{
		FullName: "Ada Lovelace", Username: "ada", Email: "ada@example.com",
		Password: goodPassword, PasswordConfirm: goodPassword,
	}
}

func TestPasswordCases(t *testing.T) {
	data, err := os.ReadFile("../../testdata/password_cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Password string
		Failed   []string
	}
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range cases {
		if got := failedRules(c.Password); !slices.Equal(got, c.Failed) {
			t.Errorf("failedRules(%q) = %v, want %v", c.Password, got, c.Failed)
		}
		_, rejected := CheckPassword(c.Password, c.Password)["password"]
		if rejected != (len(c.Failed) > 0) {
			t.Errorf("CheckPassword(%q) rejected = %v", c.Password, rejected)
		}
	}
}

func TestPasswordTooLong(t *testing.T) {
	ok := goodPassword + strings.Repeat("ş", 128-len(goodPassword))
	if f := CheckPassword(ok, ok); len(f) != 0 {
		t.Errorf("128 characters: %v", f)
	}
	long := ok + "ş"
	if f := CheckPassword(long, long); f["password"] == "" {
		t.Error("129 characters accepted")
	}
}

func TestPasswordMismatch(t *testing.T) {
	f := CheckPassword(goodPassword, goodPassword+"x")
	if len(f) != 1 || f["passwordConfirm"] != problem.PasswordMismatch {
		t.Errorf("got %v", f)
	}
}

func TestValidateCleansInput(t *testing.T) {
	r := validForm()
	r.FullName, r.Username, r.Email = " Ada Lovelace ", "Ada_L", "Ada@Example.com"
	clean, fields := r.Validate()
	if len(fields) != 0 {
		t.Fatalf("fields = %v", fields)
	}
	if clean.FullName != "Ada Lovelace" || clean.Username != "ada_l" || clean.Email != "ada@example.com" {
		t.Errorf("clean = %+v", clean)
	}
}

func TestValidateErrors(t *testing.T) {
	cases := []struct{ field, value string }{
		{"username", ""}, {"username", "ab"}, {"username", "1ada"}, {"username", "ada lovelace"},
		{"username", "şükrü"}, {"username", strings.Repeat("a", 33)},
		{"email", ""}, {"email", "ada"}, {"email", "ada@x"}, {"email", "Ada <ada@x.com>"},
		{"email", strings.Repeat("a", 250) + "@x.com"},
		{"fullName", ""}, {"fullName", "   "}, {"fullName", strings.Repeat("a", 101)}, {"fullName", "Ada\nLovelace"},
	}
	for _, c := range cases {
		r := validForm()
		switch c.field {
		case "username":
			r.Username = c.value
		case "email":
			r.Email = c.value
		case "fullName":
			r.FullName = c.value
		}
		if _, fields := r.Validate(); len(fields) != 1 || fields[c.field] == "" {
			t.Errorf("%s %q: fields = %v", c.field, c.value, fields)
		}
	}
}
