export function authErrorMessage(message: string) {
  const retryAfter = message.match(/after\s+(\d+)\s+seconds?/i)?.[1];

  if (retryAfter) {
    return `请求过于频繁，请等待 ${retryAfter} 秒后再试。`;
  }

  if (message === "Invalid login credentials") {
    return "邮箱或密码错误；如果还没有账号，请点击注册。";
  }

  if (message === "Email not confirmed") {
    return "邮箱尚未验证，请先打开确认邮件。";
  }

  return message;
}

export const REVIEW_CONFIRM_COOKIE = "offerpilot-review-after-confirm";
export const CONFIRM_PATH = "/auth/confirm";

export function loginDestination(value: unknown) {
  return value === "/review" ? "/review" : "/dashboard";
}

export function loginPath(next: unknown) {
  return loginDestination(next) === "/review" ? "/login?next=%2Freview" : "/login";
}

export function loginFeedbackUrl(
  kind: "error" | "message",
  message: string,
  next?: unknown,
) {
  const feedback = kind === "error" ? authErrorMessage(message) : message;
  const path = loginPath(next);
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}${kind}=${encodeURIComponent(feedback)}`;
}
