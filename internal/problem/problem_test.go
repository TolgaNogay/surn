package problem

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

// Someone who sees a code without a translation only learns that something went wrong.
func TestEveryCodeIsTranslated(t *testing.T) {
	file, err := parser.ParseFile(token.NewFileSet(), "problem.go", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	var codes []string
	ast.Inspect(file, func(n ast.Node) bool {
		if spec, ok := n.(*ast.ValueSpec); ok {
			code, _ := strconv.Unquote(spec.Values[0].(*ast.BasicLit).Value)
			codes = append(codes, code)
		}
		return true
	})
	if len(codes) < 30 {
		t.Fatalf("found only %d codes", len(codes))
	}
	languages, _ := filepath.Glob("../../web/lang/*.json")
	if len(languages) < 5 {
		t.Fatalf("found only %d languages", len(languages))
	}
	for _, path := range languages {
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var texts map[string]string
		if err := json.Unmarshal(data, &texts); err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		for _, code := range codes {
			if texts["error."+code] == "" {
				t.Errorf("%s has no text for error.%s", filepath.Base(path), code)
			}
		}
	}
}
