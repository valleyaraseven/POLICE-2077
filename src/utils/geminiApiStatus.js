const GEMINI_MODELS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export const verifyGeminiApi = async ({
  apiKey,
  model,
  fetchImplementation = fetch,
  timeoutMs = 10000
}) => {
  const response = await fetchImplementation(
    `${GEMINI_MODELS_ENDPOINT}/${encodeURIComponent(model)}`,
    {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(timeoutMs)
    }
  );

  return { active: response.ok, status: response.status };
};
