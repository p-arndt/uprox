package gemini

import (
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"math"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
)

const (
	encodingFloat  = "float"
	encodingBase64 = "base64"
)

type openAIEmbeddingsRequest struct {
	Model          string          `json:"model"`
	Input          json.RawMessage `json:"input"`
	Dimensions     *int            `json:"dimensions"`
	EncodingFormat string          `json:"encoding_format"`
}

type batchEmbedRequest struct {
	Requests []embedRequest `json:"requests"`
}

type embedRequest struct {
	Model   string       `json:"model"`
	Content content      `json:"content"`
	Config  *embedConfig `json:"embedContentConfig,omitempty"`
}

type embedConfig struct {
	OutputDimensionality int `json:"outputDimensionality"`
}

type batchEmbedResponse struct {
	Embeddings []struct {
		Values []float64 `json:"values"`
	} `json:"embeddings"`
	UsageMetadata *usageMetadata `json:"usageMetadata"`
}

type embeddingList struct {
	Object string         `json:"object"`
	Data   []embedding    `json:"data"`
	Model  string         `json:"model"`
	Usage  embeddingUsage `json:"usage"`
}

type embedding struct {
	Object string `json:"object"`
	Index  int    `json:"index"`
	// Embedding is a number array or a base64 string.
	Embedding any `json:"embedding"`
}

type embeddingUsage struct {
	PromptTokens int64 `json:"prompt_tokens"`
	TotalTokens  int64 `json:"total_tokens"`
}

// EmbeddingsRequest turns an OpenAI /v1/embeddings body, whose model is the bare
// upstream name, into a batchEmbedContents call. The path is relative to the
// versioned base URL.
func EmbeddingsRequest(body []byte) (upstreamPath string, upstreamBody []byte, err error) {
	in, err := readEmbeddingsRequest(body)
	if err != nil {
		return "", nil, err
	}
	inputs, err := embeddingInputs(in.Input)
	if err != nil {
		return "", nil, err
	}
	model := strings.TrimPrefix(in.Model, "models/")
	// The name becomes part of the URL, so it must not change its shape.
	if model == "" || strings.ContainsAny(model, "/\\?#%: \r\n\t") || strings.Contains(model, "..") {
		return "", nil, apierr.Field("model", "Invalid model name")
	}
	var config *embedConfig
	if in.Dimensions != nil {
		if *in.Dimensions <= 0 {
			return "", nil, apierr.Field("dimensions", "dimensions must be positive")
		}
		config = &embedConfig{OutputDimensionality: *in.Dimensions}
	}
	out := batchEmbedRequest{Requests: make([]embedRequest, 0, len(inputs))}
	for _, text := range inputs {
		out.Requests = append(out.Requests, embedRequest{
			Model:   "models/" + model,
			Content: content{Parts: []part{textPart(text)}},
			Config:  config,
		})
	}
	upstreamBody, err = json.Marshal(out)
	if err != nil {
		return "", nil, apierr.Wrap(apierr.Internal, err, "Internal gateway error")
	}
	return "/models/" + model + ":batchEmbedContents", upstreamBody, nil
}

func readEmbeddingsRequest(body []byte) (openAIEmbeddingsRequest, error) {
	var in openAIEmbeddingsRequest
	if err := json.Unmarshal(body, &in); err != nil {
		return in, apierr.Wrap(apierr.InvalidRequest, err, "Invalid embeddings request body")
	}
	switch in.EncodingFormat {
	case "", encodingFloat, encodingBase64:
		return in, nil
	default:
		return in, apierr.Field("encoding_format", "encoding_format must be float or base64")
	}
}

func embeddingInputs(raw json.RawMessage) ([]string, error) {
	var one string
	if json.Unmarshal(raw, &one) == nil && one != "" {
		return []string{one}, nil
	}
	var many []*string
	if json.Unmarshal(raw, &many) != nil || len(many) == 0 {
		return nil, apierr.Field("input", "Gemini embeddings need a string or a non-empty array of strings")
	}
	out := make([]string, len(many))
	for i, s := range many {
		if s == nil || *s == "" {
			return nil, apierr.Field("input", "Inputs must be non-empty strings")
		}
		out[i] = *s
	}
	return out, nil
}

// EmbeddingsResponse turns a batchEmbedContents answer into an OpenAI embedding
// list with float vectors. FormatEmbeddings applies the client's encoding.
func EmbeddingsResponse(model string, body []byte) ([]byte, error) {
	var in batchEmbedResponse
	if err := json.Unmarshal(body, &in); err != nil || len(in.Embeddings) == 0 {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "Gemini returned no embeddings")
	}
	tokens := in.UsageMetadata.canonical().Input
	out := embeddingList{
		Object: "list",
		Data:   make([]embedding, len(in.Embeddings)),
		Model:  model,
		Usage:  embeddingUsage{PromptTokens: tokens, TotalTokens: tokens},
	}
	for i, e := range in.Embeddings {
		if len(e.Values) == 0 {
			return nil, apierr.New(apierr.UpstreamUnavailable, "Gemini returned an empty embedding")
		}
		out.Data[i] = embedding{Object: "embedding", Index: i, Embedding: e.Values}
	}
	return json.Marshal(out)
}

// FormatEmbeddings rewrites the result of EmbeddingsResponse in the
// encoding_format of the original request. The OpenAI SDKs ask for base64 by
// default, so callers must apply it to every response.
func FormatEmbeddings(request, response []byte) ([]byte, error) {
	in, err := readEmbeddingsRequest(request)
	if err != nil || in.EncodingFormat != encodingBase64 {
		return response, err
	}
	var list struct {
		embeddingList
		Data []struct {
			Embedding []float32 `json:"embedding"`
		} `json:"data"`
	}
	if err := json.Unmarshal(response, &list); err != nil {
		return nil, apierr.Wrap(apierr.Internal, err, "Internal gateway error")
	}
	out := list.embeddingList
	out.Data = make([]embedding, len(list.Data))
	for i, e := range list.Data {
		out.Data[i] = embedding{Object: "embedding", Index: i, Embedding: packFloats(e.Embedding)}
	}
	return json.Marshal(out)
}

// packFloats is OpenAI's base64 form: little-endian float32 values.
func packFloats(values []float32) string {
	raw := make([]byte, 0, 4*len(values))
	for _, v := range values {
		raw = binary.LittleEndian.AppendUint32(raw, math.Float32bits(v))
	}
	return base64.StdEncoding.EncodeToString(raw)
}
