// Guest orders have no account. Keep proof of checkout out of receipt URLs.
export function grantOrder(response, reference, key) {
  response.headers.append("Set-Cookie",
    `__Host-studio-${reference}=${key}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000`);
  return response;
}

export function orderCredential(request, reference) {
  const prefix = `__Host-studio-${reference}=`;
  return request.headers.get("cookie")?.split(";").map(value => value.trim())
    .find(value => value.startsWith(prefix))?.slice(prefix.length) || null;
}
