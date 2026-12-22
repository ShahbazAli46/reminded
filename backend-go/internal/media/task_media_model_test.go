package media

import (
	"github.com/google/uuid"
	"testing"
)

func TestUploadReferences(t *testing.T) {
	id, other := uuid.NewString(), uuid.NewString()
	proof := uploadProof("test", 7, id)
	proofs := map[string]string{id: proof}
	if !ValidUploads("test", 7, []string{id}, proofs) || !ValidUploads("test", 7, nil, nil) {
		t.Fatal("expected valid upload and text-only reminder to be accepted")
	}
	if ValidUploads("test", 8, []string{id}, proofs) ||
		ValidUploads("test", 7, []string{other}, map[string]string{other: proof}) ||
		ValidUploads("test", 7, []string{id, id}, proofs) ||
		ValidUploads("test", 7, []string{id}, nil) {
		t.Fatal("accepted invalid upload references")
	}
}
