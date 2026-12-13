import { randomUUID } from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { ApplicationError } from "../applicationError";
import { cleanProviderMessage, parseAmiMessage, serializeAmiAction } from "../domain/telephony";

export interface AmiConnectionConfig {
  host: string;
  port: number;
  username: string;
  secret: string;
  useTls: boolean;
  timeoutMs?: number;
}

export type AmiAction = Array<[string, string]>;
type AmiMessage = Map<string, string>;

function providerError(message: string) {
  return new ApplicationError("PRECONDITION_FAILED", message);
}

export async function executeAmiActions(config: AmiConnectionConfig, actions: AmiAction[]) {
  const timeoutMs = config.timeoutMs ?? 8_000;
  return new Promise<AmiMessage[]>((resolve, reject) => {
    let settled = false;
    let buffer = "";
    let actionIndex = -1;
    let authenticated = false;
    const responses: AmiMessage[] = [];
    const loginId = `helpdesk-login-${randomUUID()}`;
    const actionIds = actions.map((action) => action.find(([key]) => key.toLowerCase() === "actionid")?.[1] ?? `helpdesk-${randomUUID()}`);
    const socket = config.useTls
      ? tls.connect({ host: config.host, port: config.port, servername: config.host, rejectUnauthorized: true })
      : net.connect({ host: config.host, port: config.port });

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve(responses);
    };

    const timer = setTimeout(() => finish(providerError("FreePBX AMI не ответил вовремя")), timeoutMs);
    const originalFinish = finish;
    const finishWithTimer = (error?: Error) => {
      clearTimeout(timer);
      originalFinish(error);
    };

    const send = (fields: AmiAction) => socket.write(serializeAmiAction(fields));
    const sendNext = () => {
      actionIndex += 1;
      const action = actions[actionIndex];
      if (!action) {
        finishWithTimer();
        return;
      }
      const actionId = actionIds[actionIndex];
      send([...action.filter(([key]) => key.toLowerCase() !== "actionid"), ["ActionId", actionId]]);
    };

    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      if (buffer.length > 1_000_000) {
        finishWithTimer(providerError("FreePBX AMI вернул слишком большой ответ"));
        return;
      }
      let boundary = buffer.indexOf("\r\n\r\n");
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 4);
        const message = parseAmiMessage(block);
        if (message.get("response")) {
          const actionId = message.get("actionid");
          const success = message.get("response")?.toLowerCase() === "success";
          const providerMessage = cleanProviderMessage(message.get("message"), success ? "Команда принята" : "Команда отклонена");
          if (!authenticated && actionId === loginId) {
            if (!success) {
              finishWithTimer(providerError(`Авторизация AMI отклонена: ${providerMessage}`));
              return;
            }
            authenticated = true;
            sendNext();
          } else if (authenticated && actionIndex >= 0 && actionId === actionIds[actionIndex]) {
            if (!success) {
              finishWithTimer(providerError(`FreePBX отклонил команду: ${providerMessage}`));
              return;
            }
            responses.push(message);
            sendNext();
            if (settled) return;
          }
        }
        boundary = buffer.indexOf("\r\n\r\n");
      }
    });
    socket.on("error", () => finishWithTimer(providerError("Не удалось подключиться к FreePBX AMI. Проверьте адрес, порт, TLS и сетевой доступ")));
    socket.on("end", () => {
      if (!settled) finishWithTimer(providerError("FreePBX AMI закрыл соединение до завершения команды"));
    });
    socket.once(config.useTls ? "secureConnect" : "connect", () => {
      send([
        ["Action", "Login"],
        ["ActionId", loginId],
        ["Username", config.username],
        ["Secret", config.secret],
        ["Events", "off"],
      ]);
    });
  });
}

export async function pingAmi(config: AmiConnectionConfig) {
  const [response] = await executeAmiActions(config, [[["Action", "Ping"]]]);
  return response;
}

export async function originateAmi(config: AmiConnectionConfig, action: AmiAction) {
  const [response] = await executeAmiActions(config, [action]);
  return response;
}
