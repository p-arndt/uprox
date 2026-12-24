package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/provider"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

const (
	// filesPerPage is the most OpenAI lists at once.
	filesPerPage = 10_000
	// maxFilePages bounds the work of one listing in a crowded account.
	maxFilePages = 50
	// ownershipTimeout bounds bookkeeping that has to outlive the client.
	ownershipTimeout = 10 * time.Second
)

// Files serves /v1/files and below. id is empty for the collection. Every file
// belongs to the project that uploaded it; the others cannot tell that it exists.
func (s *Service) Files(ctx context.Context, req *Request, method, id string, content bool) (*Reply, error) {
	return s.run(ctx, req, func(c *call) (*Reply, error) {
		target, err := c.firstConnection(domain.ProviderOpenAI)
		if err != nil {
			return nil, err
		}
		if id == "" && method == http.MethodGet {
			return s.listFiles(ctx, c, target)
		}
		return s.route(ctx, c, []routing.Target{target}, func(t routing.Target) (*plan, error) {
			if id == "" {
				return s.uploadPlan(ctx, c, t)
			}
			return s.filePlan(ctx, c, t, method, id, content)
		})
	})
}

// validFileID accepts the alphabet of provider ids, which is safe in a URL and
// in the database.
func validFileID(id string) bool {
	if id == "" || len(id) > 256 {
		return false
	}
	for _, b := range []byte(id) {
		if !isBase64(b) || b == '+' || b == '/' {
			return false
		}
	}
	return true
}

func filesURL(t routing.Target, path string, query url.Values) (string, error) {
	base, err := provider.BaseURL(t.Connection)
	if err != nil {
		return "", misconfigured(err)
	}
	if len(query) > 0 {
		path += "?" + query.Encode()
	}
	return base + "/files" + path, nil
}

// owned returns those of the ids that the project may use on a connection.
func (s *Service) owned(ctx context.Context, c *call, t routing.Target, ids []string) (map[string]bool, error) {
	owned, err := s.FileOwners.Owned(ctx, t.Connection.ID, c.Principal.Token.ProjectID, ids)
	if err != nil {
		return nil, apierr.Wrap(apierr.Unavailable, err, "File ownership cannot be checked at the moment")
	}
	return owned, nil
}

func (s *Service) filePlan(ctx context.Context, c *call, t routing.Target, method, id string, content bool) (*plan, error) {
	missing := apierr.New(apierr.NotFound, "File not found")
	if !validFileID(id) {
		return nil, missing
	}
	owned, err := s.owned(ctx, c, t, []string{id})
	if err != nil {
		return nil, err
	}
	if !owned[id] {
		return nil, missing
	}
	path := "/" + id
	if content {
		path += "/content"
	}
	p := &plan{method: method, unbilled: true, opaque: true}
	if p.url, err = filesURL(t, path, nil); err != nil {
		return nil, err
	}
	if method == http.MethodDelete {
		p.opaque = false
		p.accept = func([]byte) error {
			s.release(ctx, c, t, id)
			return nil
		}
	}
	return p, nil
}

// release forgets a deleted file. A leftover row does no harm: it points to a
// file that the provider no longer has.
func (s *Service) release(ctx context.Context, c *call, t routing.Target, id string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), ownershipTimeout)
	defer cancel()
	if err := s.FileOwners.Release(ctx, t.Connection.ID, c.Principal.Token.ProjectID, id); err != nil {
		s.Log.WarnContext(ctx, "deleted file is still recorded", "request_id", c.ID, "file_id", id, "error", err)
	}
}

func (s *Service) uploadPlan(ctx context.Context, c *call, t routing.Target) (*plan, error) {
	if !isForm(c.Header.Get("Content-Type")) {
		return nil, errNotForm()
	}
	target, err := filesURL(t, "", pick(c.Query, "purpose"))
	if err != nil {
		return nil, err
	}
	return &plan{
		url: target, unbilled: true,
		contentType: c.Header.Get("Content-Type"),
		open:        func() (io.Reader, int64) { return c.Upload, c.UploadSize },
		accept:      func(body []byte) error { return s.claim(ctx, c, t, body) },
	}, nil
}

// claim records the owner of an uploaded file. A file without an owner would be
// lost to everybody, so it is deleted again when that fails.
func (s *Service) claim(ctx context.Context, c *call, t routing.Target, body []byte) error {
	id, _ := rawjson.Lookup(body, "id")
	if !validFileID(id) {
		return apierr.New(apierr.UpstreamUnavailable, "The provider did not name the uploaded file")
	}
	// The file exists by now, whether or not the client is still there.
	ctx = context.WithoutCancel(ctx)
	claimCtx, cancel := context.WithTimeout(ctx, ownershipTimeout)
	defer cancel()
	err := s.FileOwners.Claim(claimCtx, t.Connection.ID, c.Principal.Token.ProjectID, id)
	if err == nil {
		return nil
	}
	// A file that another project owns is not ours to delete.
	if !errors.Is(err, ErrFileTaken) {
		if undo := s.deleteFile(ctx, c, t, id); undo != nil {
			s.Log.ErrorContext(ctx, "file without an owner left at the provider", "request_id", c.ID,
				"connection", t.Connection.Slug, "file_id", id, "error", undo)
		}
	}
	return apierr.Wrap(apierr.Unavailable, err, "The file could not be assigned to your project")
}

func (s *Service) deleteFile(ctx context.Context, c *call, t routing.Target, id string) error {
	ctx, cancel := context.WithTimeout(ctx, ownershipTimeout)
	defer cancel()
	target, err := filesURL(t, "/"+id, nil)
	if err != nil {
		return err
	}
	req, _, err := s.newRequest(ctx, c, &attempt{target: t, plan: &plan{method: http.MethodDelete, url: target}})
	if err != nil {
		return err
	}
	resp, err := s.Upstream.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("provider answered with status %d", resp.StatusCode)
	}
	return nil
}

// fileList is the wire shape of a listing.
type fileList struct {
	Object  string            `json:"object"`
	Data    []json.RawMessage `json:"data"`
	FirstID *string           `json:"first_id"`
	LastID  *string           `json:"last_id"`
	HasMore bool              `json:"has_more"`
}

// listFiles walks the account's files until it has one page of the project's
// own. Filtering a single provider page is not enough: the SDKs stop at the first
// empty page, although later ones may hold files of this project.
func (s *Service) listFiles(ctx context.Context, c *call, t routing.Target) (*Reply, error) {
	limit, query, err := s.listQuery(ctx, c, t)
	if err != nil {
		return nil, err
	}
	out := fileList{Object: "list", Data: []json.RawMessage{}}
	for page := 0; ; page++ {
		if page == maxFilePages {
			if len(out.Data) == 0 {
				return nil, apierr.New(apierr.UpstreamUnavailable, "The provider account holds too many files to list")
			}
			out.HasMore = true
			break
		}
		next, err := s.filesPage(ctx, c, t, query, limit, &out)
		if err != nil {
			return nil, err
		}
		if next == "" {
			break
		}
		query.Set("after", next)
	}
	body, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	s.record(ctx, c, outcome{status: domain.StatusOK, code: http.StatusOK})
	return &Reply{Status: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}}, Body: body}, nil
}

func (s *Service) listQuery(ctx context.Context, c *call, t routing.Target) (limit int, query url.Values, err error) {
	limit = filesPerPage
	if raw := c.Query.Get("limit"); raw != "" {
		if limit, err = strconv.Atoi(raw); err != nil || limit < 1 || limit > filesPerPage {
			return 0, nil, apierr.Field("limit", "limit must be between 1 and %d", filesPerPage)
		}
	}
	query = pick(c.Query, "purpose", "order", "after")
	query.Set("limit", strconv.Itoa(filesPerPage))
	if after := query.Get("after"); after != "" {
		unknown := apierr.Field("after", "after must be the id of one of your files")
		if !validFileID(after) {
			return 0, nil, unknown
		}
		owned, err := s.owned(ctx, c, t, []string{after})
		if err != nil {
			return 0, nil, err
		}
		if !owned[after] {
			return 0, nil, unknown
		}
	}
	return limit, query, nil
}

// filesPage adds one provider page to out and returns the cursor of the next, or
// "" when out is complete.
func (s *Service) filesPage(ctx context.Context, c *call, t routing.Target, query url.Values, limit int, out *fileList) (string, error) {
	page, ids, err := s.fetchFiles(ctx, c, t, query)
	if err != nil || len(ids) == 0 {
		return "", err
	}
	owned, err := s.owned(ctx, c, t, ids)
	if err != nil {
		return "", err
	}
	for i, id := range ids {
		if !owned[id] {
			continue
		}
		if len(out.Data) == limit {
			out.HasMore = true
			return "", nil
		}
		if out.FirstID == nil {
			out.FirstID = &id
		}
		out.LastID = &id
		out.Data = append(out.Data, page.Data[i])
	}
	if last := ids[len(ids)-1]; page.HasMore && last != query.Get("after") {
		return last, nil
	}
	return "", nil
}

func (s *Service) fetchFiles(ctx context.Context, c *call, t routing.Target, query url.Values) (*fileList, []string, error) {
	target, err := filesURL(t, "", query)
	if err != nil {
		return nil, nil, err
	}
	a := &attempt{target: t, plan: &plan{method: http.MethodGet, url: target, unbilled: true}}
	c.current = a
	resp, err := s.send(ctx, c, a)
	if err != nil {
		return nil, nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	page := &fileList{}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxAnswerBody)).Decode(page); err != nil {
		return nil, nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider's file list could not be read")
	}
	ids := make([]string, len(page.Data))
	for i, raw := range page.Data {
		if ids[i], _ = rawjson.Lookup(raw, "id"); !validFileID(ids[i]) {
			return nil, nil, apierr.New(apierr.UpstreamUnavailable, "The provider's file list could not be read")
		}
	}
	return page, ids, nil
}
