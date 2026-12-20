export async function fetchOk(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

export const fetchJson = async (url) => (await fetchOk(url)).json();

export const errorText = (error) => (error.name === "TimeoutError" ? "timed out" : error.message || String(error));
