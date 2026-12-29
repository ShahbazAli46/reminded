package task

import "testing"

func TestSharedScheduleRequiresActiveAcceptedTask(t *testing.T) {
	for _, status := range []string{"pending", "done_pending_confirmation", "completed", "cancelled", "declined", ""} {
		if canReschedule(status) {
			t.Errorf("rescheduling allowed for %q", status)
		}
	}
	if !canReschedule("upcoming") {
		t.Fatal("accepted active task cannot be rescheduled")
	}
}

func TestEditRecipientsIncludeBothParticipantsOnce(t *testing.T) {
	assignee := int64(22)
	ids := taskParticipants(&Task{CreatorID: 11, AssigneeID: &assignee})
	if len(ids) != 2 || ids[0] != 11 || ids[1] != 22 {
		t.Fatalf("unexpected shared recipients %v", ids)
	}
	assignee = 11
	if ids = taskParticipants(&Task{CreatorID: 11, AssigneeID: &assignee}); len(ids) != 1 || ids[0] != 11 {
		t.Fatalf("duplicate personal reminder recipient %v", ids)
	}
	if ids = taskParticipants(&Task{CreatorID: 11}); len(ids) != 1 || ids[0] != 11 {
		t.Fatalf("unexpected unregistered recipient %v", ids)
	}
}
