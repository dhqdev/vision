package store

import (
	"context"
	"testing"
)

// The family phone: a profile that turns the notifications off does not turn
// them off for the others, and a device that is gone is gone for everybody.
func TestPushSubscriptionsArePerProfile(t *testing.T) {
	st, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	u := &User{ID: "u1", Email: "a@example.com", Name: "A", PasswordHash: "x", Role: RoleUser}
	if err := st.CreateUser(ctx, u); err != nil {
		t.Fatal(err)
	}
	if _, err := st.EnsureMainProfile(ctx, u); err != nil {
		t.Fatal(err)
	}
	if err := st.CreateProfile(ctx, &Profile{ID: "p2", UserID: "u1", Name: "Bia"}); err != nil {
		t.Fatal(err)
	}
	const phone = "https://fcm.googleapis.com/fcm/send/celular"
	devices := func(profile string) int {
		t.Helper()
		list, err := st.PushSubscriptions(ctx, profile)
		if err != nil {
			t.Fatal(err)
		}
		return len(list)
	}
	subscribe := func(profile string) {
		t.Helper()
		if err := st.SavePushSubscription(ctx, &PushSubscription{Endpoint: phone, UserID: "u1", ProfileID: profile, P256dh: "k", Auth: "a"}); err != nil {
			t.Fatal(err)
		}
	}
	subscribe("u1")
	subscribe("p2")
	if err := st.DeletePushSubscription(ctx, "u1", phone); err != nil {
		t.Fatal(err)
	}
	if devices("u1") != 0 || devices("p2") != 1 {
		t.Errorf("after one profile left: u1 has %d devices, p2 has %d; want 0 and 1", devices("u1"), devices("p2"))
	}
	subscribe("u1")
	if err := st.DeletePushSubscription(ctx, "", phone); err != nil {
		t.Fatal(err)
	}
	if devices("u1") != 0 || devices("p2") != 0 {
		t.Errorf("the device is gone, but u1 has %d and p2 has %d", devices("u1"), devices("p2"))
	}
}
