import { useState, useEffect } from "react";
import { fetchAnalytics, AnalyticsData } from "../api/analytics.js";

/**
 * Fetches publisher analytics for the given API key and tracks loading and
 * error state. The request runs again whenever `apiKey` changes.
 *
 * @param apiKey - Publisher API key used to authorize the analytics request.
 * @returns An object with `data` (null until loaded), `loading`, and `error`.
 */
export function useAnalytics(apiKey: string) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!apiKey) return;
    setLoading(true);
    fetchAnalytics(apiKey)
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [apiKey]);

  return { data, loading, error };
}
