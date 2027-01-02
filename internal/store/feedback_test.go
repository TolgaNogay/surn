package store

import "testing"

func TestFeedbackIsScopedToOwner(t *testing.T) {
	st, _ := openTemp(t)
	defer st.Close()

	first := Feedback{Kind: "idea", Title: "First", Message: "First feedback"}
	second := Feedback{Kind: "bug", Title: "Second", Message: "Second feedback"}
	if _, err := st.CreateFeedback(t.Context(), "member:1", first); err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateFeedback(t.Context(), "member:2", second); err != nil {
		t.Fatal(err)
	}

	got, err := st.Feedback(t.Context(), "member:1")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Title != first.Title {
		t.Fatalf("unexpected feedback: %+v", got)
	}
}
