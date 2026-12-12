import { roomAPI, toyClient } from "./gameServer";
import { getAPIName } from "./getAPIName";
export async function sendMessage<Response>(
  message: object,
  timeoutMs = 15000,
): Promise<Response> {
  const response = await fetch(roomAPI(getAPIName(message)), {
    ...(toyClient
      ? ({
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
        } as const)
      : {}),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error) => {
    if (!toyClient) throw error;
    throw new Error(
      "暂时无法连接联机服务器。请检查网络后重试，或返回主菜单进行本地对战。",
    );
  });
  const result = await response.json().catch(() => {
    throw new Error("联机服务暂时不可用，请稍后重试。");
  });
  if (!response.ok)
    throw new Error(
      typeof result.error === "string" ? result.error : "连接失败",
    );
  return result as Response;
}
