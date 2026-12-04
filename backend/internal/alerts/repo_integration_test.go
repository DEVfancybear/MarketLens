package alerts

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Run with ALERTS_INTEGRATION_DATABASE_URL set to a migrated disposable/dev
// database. The explicit variable prevents ordinary unit tests from mutating a
// configured production DATABASE_URL by accident.
func TestRepoIntegrationAlertLifecycleAndPushToken(t *testing.T) {
	databaseURL := os.Getenv("ALERTS_INTEGRATION_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("ALERTS_INTEGRATION_DATABASE_URL is not set")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer pool.Close()

	email := fmt.Sprintf("alerts-integration-%d@example.test", time.Now().UnixNano())
	var userID string
	if err := pool.QueryRow(ctx, `INSERT INTO users (email) VALUES ($1) RETURNING id`, email).Scan(&userID); err != nil {
		t.Fatalf("create test user: %v", err)
	}
	defer pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1`, userID)

	repo := NewRepo(pool)
	created, err := repo.Create(ctx, userID, CreateInput{
		ClientID:  "alert-integration-1",
		Symbol:    "EURUSD",
		Condition: "crossUp",
		Price:     1.12,
		Channels:  &Channels{Sound: true, Push: true},
	})
	if err != nil {
		t.Fatalf("create alert: %v", err)
	}
	duplicate, err := repo.Create(ctx, userID, CreateInput{
		ClientID:  "alert-integration-1",
		Symbol:    "EURUSD",
		Condition: "crossUp",
		Price:     1.125,
	})
	if err != nil {
		t.Fatalf("idempotent create: %v", err)
	}
	if duplicate.ID != created.ID || duplicate.Price != 1.125 {
		t.Fatalf("create should upsert same row: created=%+v duplicate=%+v", created, duplicate)
	}
	if duplicate.ArmingRevision != created.ArmingRevision+1 {
		t.Fatalf("arming revision should advance on price change: created=%d duplicate=%d", created.ArmingRevision, duplicate.ArmingRevision)
	}

	enabled := false
	price := 1.13
	patched, err := repo.Patch(ctx, userID, created.ClientID, PatchInput{
		Price:   &price,
		Enabled: &enabled,
	})
	if err != nil {
		t.Fatalf("patch alert: %v", err)
	}
	if patched.Enabled || patched.Price != price {
		t.Fatalf("unexpected patch result: %+v", patched)
	}

	fixedEvidence := TriggerInput{
		ArmingRevision: patched.ArmingRevision,
		Previous:       &TechnicalEvidencePoint{Price: 1.129, Timestamp: 1_750_000_000},
		Current:        &TechnicalEvidencePoint{Price: 1.131, Timestamp: 1_750_000_001},
	}
	_, _, err = repo.Trigger(ctx, userID, created.ClientID, fixedEvidence)
	if !errors.Is(err, ErrBadRequest) {
		t.Fatalf("disabled trigger error = %v, want ErrBadRequest", err)
	}
	enabled = true
	patched, err = repo.Patch(ctx, userID, created.ClientID, PatchInput{Enabled: &enabled})
	if err != nil {
		t.Fatalf("enable alert: %v", err)
	}

	triggered, event, err := repo.Trigger(ctx, userID, created.ClientID, fixedEvidence)
	if err != nil {
		t.Fatalf("trigger alert: %v", err)
	}
	if triggered.Status != "triggered" || event.AlertID != created.ClientID {
		t.Fatalf("unexpected trigger: alert=%+v event=%+v", triggered, event)
	}
	if triggered.ArmingRevision != patched.ArmingRevision {
		t.Fatalf("trigger changed arming revision: before=%d after=%d", patched.ArmingRevision, triggered.ArmingRevision)
	}
	if !event.TriggeredAt.Equal(evidenceTimestamp(fixedEvidence.Current.Timestamp)) {
		t.Fatalf("event triggeredAt = %v, want evidence time", event.TriggeredAt)
	}
	_, _, err = repo.Trigger(ctx, userID, created.ClientID, fixedEvidence)
	if !errors.Is(err, ErrAlreadyTriggered) {
		t.Fatalf("duplicate one-time trigger error = %v, want ErrAlreadyTriggered", err)
	}

	recurring, err := repo.Create(ctx, userID, CreateInput{
		ClientID:  "repo-recurring-idempotency",
		Symbol:    "EURUSD",
		Condition: "above",
		Price:     1.14,
		Recurring: true,
	})
	if err != nil {
		t.Fatalf("create recurring alert: %v", err)
	}
	recurringEvidence := TriggerInput{
		ArmingRevision: recurring.ArmingRevision,
		Current:        &TechnicalEvidencePoint{Price: 1.141, Timestamp: 1_750_000_100.25},
	}
	triggeredRecurring, _, err := repo.Trigger(ctx, userID, recurring.ClientID, recurringEvidence)
	if err != nil || triggeredRecurring.Status != "active" {
		t.Fatalf("trigger recurring alert: alert=%+v err=%v", triggeredRecurring, err)
	}
	_, _, err = repo.Trigger(ctx, userID, recurring.ClientID, recurringEvidence)
	if !errors.Is(err, ErrAlreadyTriggered) {
		t.Fatalf("duplicate recurring trigger error = %v, want ErrAlreadyTriggered", err)
	}
	recurringEvents, err := repo.ListEvents(ctx, userID, recurring.ClientID, MaxHistory)
	if err != nil || len(recurringEvents) != 1 {
		t.Fatalf("duplicate recurring trigger inserted history: events=%+v err=%v", recurringEvents, err)
	}
	// Another evaluator (open tab, worker, second device) observing a later
	// tick inside the rearm window collapses onto the same event.
	recurringEvidence.Current.Timestamp += 2
	_, insideWindow, err := repo.Trigger(ctx, userID, recurring.ClientID, recurringEvidence)
	if !errors.Is(err, ErrAlreadyTriggered) || insideWindow.ID != recurringEvents[0].ID {
		t.Fatalf("recurring trigger inside rearm window: event=%+v err=%v", insideWindow, err)
	}
	recurringEvidence.Current.Timestamp += RecurringRearmWindow.Seconds()
	if _, _, err = repo.Trigger(ctx, userID, recurring.ClientID, recurringEvidence); err != nil {
		t.Fatalf("recurring observation after the rearm window should create a new event: %v", err)
	}
	if err := repo.Delete(ctx, userID, created.ClientID); err != nil {
		t.Fatalf("delete alert: %v", err)
	}
	history, err := repo.ListHistory(ctx, userID, MaxHistory)
	if err != nil {
		t.Fatalf("list retained history: %v", err)
	}
	foundDeletedAlertEvent := false
	for _, historyEvent := range history {
		if historyEvent.AlertID == created.ClientID {
			foundDeletedAlertEvent = true
			break
		}
	}
	if !foundDeletedAlertEvent {
		t.Fatalf("history should survive alert delete: %+v", history)
	}

	dynamicTarget := &TechnicalAlertTarget{
		Version:       1,
		Kind:          "dynamic-line",
		A:             &TechnicalAlertPoint{Time: 1_750_000_000, Price: 1.12},
		B:             &TechnicalAlertPoint{Time: 1_750_003_600, Price: 1.13},
		Domain:        "ray",
		Interpolation: "linear",
	}
	dynamic, err := repo.Create(ctx, userID, CreateInput{
		ClientID:        "alert-dynamic-integration-1",
		Symbol:          "EURUSD",
		Condition:       "crossUp",
		Price:           1.125,
		TechnicalTarget: dynamicTarget,
	})
	if err != nil {
		t.Fatalf("create dynamic alert: %v", err)
	}
	if dynamic.TechnicalTarget == nil || dynamic.TechnicalTarget.Domain != "ray" {
		t.Fatalf("dynamic target did not round trip on create: %+v", dynamic)
	}
	note := "notification-only edit"
	notificationEdit, err := repo.Patch(ctx, userID, dynamic.ClientID, PatchInput{Note: &note})
	if err != nil {
		t.Fatalf("patch dynamic notification metadata: %v", err)
	}
	if notificationEdit.ArmingRevision != dynamic.ArmingRevision {
		t.Fatalf("notification edit re-armed alert: before=%d after=%d", dynamic.ArmingRevision, notificationEdit.ArmingRevision)
	}
	dynamic = notificationEdit
	dynamicRetry, err := repo.Create(ctx, userID, CreateInput{
		ClientID: "alert-dynamic-integration-1", Symbol: "EURUSD", Condition: "crossUp", Price: 1.126,
	})
	if err != nil {
		t.Fatalf("retry dynamic alert without target: %v", err)
	}
	if dynamicRetry.ID != dynamic.ID || dynamicRetry.TechnicalTarget == nil {
		t.Fatalf("idempotent upsert should preserve technical target: %+v", dynamicRetry)
	}
	items, err := repo.List(ctx, userID, "active")
	if err != nil {
		t.Fatalf("list dynamic alerts: %v", err)
	}
	foundDynamic := false
	for _, item := range items {
		if item.ClientID == dynamic.ClientID {
			foundDynamic = item.TechnicalTarget != nil && item.TechnicalTarget.Kind == "dynamic-line"
		}
	}
	if !foundDynamic {
		t.Fatalf("list did not preserve dynamic technical target: %+v", items)
	}
	patchedTarget := *dynamicTarget
	patchedTarget.Domain = "infinite"
	dynamic, err = repo.Patch(ctx, userID, dynamic.ClientID, PatchInput{
		TechnicalTarget: &patchedTarget,
	})
	if err != nil {
		t.Fatalf("patch dynamic technical target: %v", err)
	}
	if dynamic.TechnicalTarget == nil || dynamic.TechnicalTarget.Domain != "infinite" {
		t.Fatalf("patched dynamic target did not round trip: %+v", dynamic.TechnicalTarget)
	}
	_, _, err = repo.Trigger(ctx, userID, dynamic.ClientID, TriggerInput{
		ArmingRevision: dynamic.ArmingRevision,
		Current:        &TechnicalEvidencePoint{Price: 1.141, Timestamp: 1_750_007_200},
	})
	if !errors.Is(err, ErrBadRequest) {
		t.Fatalf("dynamic cross trigger without previous evidence error = %v, want ErrBadRequest", err)
	}
	evaluatedTarget := 1.14
	triggerPrice := 1.141
	_, dynamicEvent, err := repo.Trigger(ctx, userID, dynamic.ClientID, TriggerInput{
		TriggerPrice:   &triggerPrice,
		TargetPrice:    &evaluatedTarget,
		ArmingRevision: dynamic.ArmingRevision,
		Previous:       &TechnicalEvidencePoint{Price: 1.139, Timestamp: 1_750_007_100},
		Current:        &TechnicalEvidencePoint{Price: triggerPrice, Timestamp: 1_750_007_200},
	})
	if err != nil {
		t.Fatalf("trigger dynamic alert: %v", err)
	}
	if dynamicEvent.TargetPrice != evaluatedTarget {
		t.Fatalf("dynamic event target price = %v, want %v", dynamicEvent.TargetPrice, evaluatedTarget)
	}
	if err := repo.Delete(ctx, userID, dynamic.ClientID); err != nil {
		t.Fatalf("delete dynamic alert: %v", err)
	}

	expiring, err := repo.Create(ctx, userID, CreateInput{
		ClientID: "alert-expiration-integration-1", Symbol: "EURUSD", Condition: "above", Price: 1.2,
	})
	if err != nil {
		t.Fatalf("create expiring alert: %v", err)
	}
	expiredStatus := "expired"
	expired, err := repo.Patch(ctx, userID, expiring.ClientID, PatchInput{Status: &expiredStatus})
	if err != nil {
		t.Fatalf("expire alert: %v", err)
	}
	if expired.Status != "expired" || expired.ArmingRevision != expiring.ArmingRevision {
		t.Fatalf("unexpected expired alert: %+v", expired)
	}
	expiredItems, err := repo.List(ctx, userID, "expired")
	if err != nil || len(expiredItems) != 1 || expiredItems[0].ID != expiring.ID {
		t.Fatalf("expired list = %+v, err=%v", expiredItems, err)
	}
	snapshot, err := repo.Snapshot(ctx, userID)
	if err != nil || len(snapshot.ExpiredAlerts) != 1 || snapshot.ExpiredAlerts[0].ID != expiring.ID {
		t.Fatalf("expired snapshot = %+v, err=%v", snapshot.ExpiredAlerts, err)
	}
	activeStatus := "active"
	rearmed, err := repo.Patch(ctx, userID, expiring.ClientID, PatchInput{Status: &activeStatus})
	if err != nil || rearmed.ArmingRevision != expired.ArmingRevision+1 {
		t.Fatalf("rearm expired alert = %+v, err=%v", rearmed, err)
	}
	if err := repo.Delete(ctx, userID, expiring.ClientID); err != nil {
		t.Fatalf("delete expiring alert: %v", err)
	}

	token, err := repo.UpsertPushToken(ctx, userID, PushTokenInput{
		FCMToken:   "integration-token",
		Platform:   "web",
		Permission: "granted",
	})
	if err != nil {
		t.Fatalf("upsert token: %v", err)
	}
	updatedToken, err := repo.UpsertPushToken(ctx, userID, PushTokenInput{
		FCMToken:   "integration-token",
		Platform:   "web",
		Permission: "default",
	})
	if err != nil {
		t.Fatalf("refresh token: %v", err)
	}
	if updatedToken.ID != token.ID || updatedToken.Permission != "default" {
		t.Fatalf("token should update in place: before=%+v after=%+v", token, updatedToken)
	}
	if err := repo.DeletePushToken(ctx, userID, "integration-token"); err != nil {
		t.Fatalf("delete token: %v", err)
	}
}

func TestRepoIntegrationPushDeviceKeepsUnknownTimeZoneUnknown(t *testing.T) {
	databaseURL := os.Getenv("ALERTS_INTEGRATION_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("ALERTS_INTEGRATION_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer pool.Close()

	suffix := time.Now().UnixNano()
	var userID string
	if err := pool.QueryRow(ctx, `INSERT INTO users (email) VALUES ($1) RETURNING id`,
		fmt.Sprintf("push-zone-%d@example.test", suffix)).Scan(&userID); err != nil {
		t.Fatalf("create test user: %v", err)
	}
	defer pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1`, userID)
	firebaseUID := fmt.Sprintf("push-zone-%d", suffix)
	if _, err := pool.Exec(ctx, `
INSERT INTO auth_identities (user_id, provider, provider_uid, firebase_uid)
VALUES ($1, 'google', $2, $2)`, userID, firebaseUID); err != nil {
		t.Fatalf("create test identity: %v", err)
	}

	repo := NewRepo(pool)
	token := fmt.Sprintf("push-zone-token-%d", suffix)
	device, err := repo.EnsurePushDevice(ctx, firebaseUID, token)
	if err != nil {
		t.Fatalf("ensure device: %v", err)
	}
	if device.NotificationTimeZone != "" {
		t.Fatalf("new device zone = %q, want unknown", device.NotificationTimeZone)
	}

	put := func(zone string) PushDevice {
		t.Helper()
		current, err := repo.GetPushDevice(ctx, firebaseUID, token)
		if err != nil {
			t.Fatalf("get device: %v", err)
		}
		current.NotificationTimeZone = zone
		if _, err := repo.PutPushDevice(ctx, PushDevicePutInput{
			FirebaseUID: firebaseUID, ExpectedVersion: current.Version, Device: current,
		}); err != nil {
			t.Fatalf("put zone %q: %v", zone, err)
		}
		stored, err := repo.GetPushDevice(ctx, firebaseUID, token)
		if err != nil {
			t.Fatalf("reload device: %v", err)
		}
		return stored
	}
	if got := put("Asia/Ho_Chi_Minh").NotificationTimeZone; got != "Asia/Ho_Chi_Minh" {
		t.Fatalf("reported zone = %q", got)
	}
	if got := put("").NotificationTimeZone; got != "" {
		t.Fatalf("cleared zone = %q, want unknown (not UTC)", got)
	}
}
