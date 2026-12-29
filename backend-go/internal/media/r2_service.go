package media

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/google/uuid"
	"reminder-backend-go/internal/config"
)

const presignedURLTTL = 10 * time.Minute

type PresignedUpload struct {
	ObjectID  string            `json:"objectId"`
	ObjectKey string            `json:"objectKey"`
	UploadURL string            `json:"uploadUrl"`
	ExpiresIn int               `json:"expiresIn"`
	Headers   map[string]string `json:"headers"`
}

type PresignedDownload struct {
	ObjectKey   string `json:"objectKey"`
	DownloadURL string `json:"downloadUrl"`
	ExpiresIn   int    `json:"expiresIn"`
}

type R2Service struct {
	cfg config.R2Config
}

func NewR2Service(cfg config.R2Config) *R2Service {
	return &R2Service{cfg: cfg}
}

func (s *R2Service) client() (*s3.Client, error) {
	var missing []string
	if s.cfg.Endpoint == "" {
		missing = append(missing, "R2_ENDPOINT")
	}
	if s.cfg.Bucket == "" {
		missing = append(missing, "R2_BUCKET")
	}
	if s.cfg.AccessKeyID == "" {
		missing = append(missing, "R2_ACCESS_KEY_ID")
	}
	if s.cfg.SecretAccessKey == "" {
		missing = append(missing, "R2_SECRET_ACCESS_KEY")
	}
	if len(missing) > 0 {
		return nil, fmt.Errorf("R2 storage is not configured: %s", strings.Join(missing, ", "))
	}

	region := s.cfg.Region
	if region == "" {
		region = "auto"
	}

	awsCfg := aws.Config{
		Region:      region,
		Credentials: credentials.NewStaticCredentialsProvider(s.cfg.AccessKeyID, s.cfg.SecretAccessKey, ""),
	}
	client := s3.NewFromConfig(awsCfg, func(o *s3.Options) {
		o.BaseEndpoint = aws.String(s.cfg.Endpoint)
		o.UsePathStyle = true
	})
	return client, nil
}

func (s *R2Service) CreatePresignedUpload(ctx context.Context, contentType string) (*PresignedUpload, error) {
	client, err := s.client()
	if err != nil {
		return nil, err
	}

	objectID := uuid.NewString()
	objectKey := "media/" + objectID
	presigner := s3.NewPresignClient(client)
	res, err := presigner.PresignPutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(s.cfg.Bucket),
		Key:         aws.String(objectKey),
		ContentType: aws.String(contentType),
	}, s3.WithPresignExpires(presignedURLTTL))
	if err != nil {
		return nil, err
	}

	return &PresignedUpload{
		ObjectID:  objectID,
		ObjectKey: objectKey,
		UploadURL: res.URL,
		ExpiresIn: int(presignedURLTTL.Seconds()),
		Headers:   map[string]string{"Content-Type": contentType},
	}, nil
}

func (s *R2Service) CreatePresignedDownload(ctx context.Context, objectID string) (*PresignedDownload, error) {
	client, err := s.client()
	if err != nil {
		return nil, err
	}

	objectKey := "media/" + objectID
	presigner := s3.NewPresignClient(client)
	res, err := presigner.PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(s.cfg.Bucket),
		Key:    aws.String(objectKey),
	}, s3.WithPresignExpires(presignedURLTTL))
	if err != nil {
		return nil, err
	}

	return &PresignedDownload{
		ObjectKey:   objectKey,
		DownloadURL: res.URL,
		ExpiresIn:   int(presignedURLTTL.Seconds()),
	}, nil
}

func (s *R2Service) Delete(ctx context.Context, objectID string) error {
	client, err := s.client()
	if err != nil {
		return err
	}
	_, err = client.DeleteObject(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(s.cfg.Bucket),
		Key:    aws.String("media/" + objectID),
	})
	return err
}

func (s *R2Service) CreatePresignedAvatarUpload(ctx context.Context, contentType string) (*PresignedUpload, error) {
	client, err := s.client()
	if err != nil {
		return nil, err
	}

	objectID := uuid.NewString()
	objectKey := "avatars/" + objectID
	presigner := s3.NewPresignClient(client)
	res, err := presigner.PresignPutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(s.cfg.Bucket),
		Key:         aws.String(objectKey),
		ContentType: aws.String(contentType),
	}, s3.WithPresignExpires(presignedURLTTL))
	if err != nil {
		return nil, err
	}

	return &PresignedUpload{
		ObjectID:  objectID,
		ObjectKey: objectKey,
		UploadURL: res.URL,
		ExpiresIn: int(presignedURLTTL.Seconds()),
		Headers:   map[string]string{"Content-Type": contentType},
	}, nil
}

func (s *R2Service) CreatePresignedAvatarDownload(ctx context.Context, objectID string) (*PresignedDownload, error) {
	client, err := s.client()
	if err != nil {
		return nil, err
	}

	objectKey := "avatars/" + objectID
	presigner := s3.NewPresignClient(client)
	res, err := presigner.PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(s.cfg.Bucket),
		Key:    aws.String(objectKey),
	}, s3.WithPresignExpires(presignedURLTTL))
	if err != nil {
		return nil, err
	}

	return &PresignedDownload{
		ObjectKey:   objectKey,
		DownloadURL: res.URL,
		ExpiresIn:   int(presignedURLTTL.Seconds()),
	}, nil
}

func (s *R2Service) DeleteAvatar(ctx context.Context, objectID string) error {
	client, err := s.client()
	if err != nil {
		return err
	}
	_, err = client.DeleteObject(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(s.cfg.Bucket),
		Key:    aws.String("avatars/" + objectID),
	})
	return err
}
