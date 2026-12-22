export async function getExportErrorMessage(
  response: Response
): Promise<string> {
  // Proxies and gateways answer with HTML, plain text or their own JSON shape
  const body = await response.json().catch(() => null);

  if (typeof body?.error === 'string' && body.error) {
    return body.error;
  }

  return `Export failed because the server sent an unexpected response (status ${response.status}). Please try again.`;
}
