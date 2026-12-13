import net, { type AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buildOriginateAction, parseAmiMessage } from "../domain/telephony";
import { executeAmiActions, originateAmi, pingAmi, type AmiAction } from "./asteriskAmi";

type FakeResponse = { response?: string; message?: string };
type ReceivedAction = Map<string, string>;

const servers: net.Server[] = [];

async function startAmiServer(reply: (action: ReceivedAction) => FakeResponse) {
  const received: ReceivedAction[] = [];
  const server = net.createServer((socket) => {
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let boundary = buffer.indexOf("\r\n\r\n");
      while (boundary >= 0) {
        const action = parseAmiMessage(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 4);
        received.push(action);
        const result = reply(action);
        socket.write(`Response: ${result.response ?? "Success"}\r\nActionID: ${action.get("actionid") ?? ""}\r\nMessage: ${result.message ?? "Accepted"}\r\n\r\n`);
        boundary = buffer.indexOf("\r\n\r\n");
      }
    });
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    received,
    config: {
      host: "127.0.0.1",
      port: address.port,
      username: "helpdesk",
      secret: "qa-ami-secret",
      useTls: false,
      timeoutMs: 1_500,
    },
  };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => {
    server.close(() => resolve());
  })));
});

describe("Asterisk AMI adapter", () => {
  it("authenticates, runs Ping and Originate sequentially, and preserves ActionId", async () => {
    const fake = await startAmiServer((action) => ({
      response: action.get("action") === "Login" && action.get("secret") !== "qa-ami-secret" ? "Error" : "Success",
      message: action.get("action") === "Originate" ? "Originate successfully queued" : "Accepted",
    }));
    const originate = buildOriginateAction({
      actionId: "helpdesk-call-fixed-id",
      operatorExtension: "101",
      destination: "+74951234567",
      dialContext: "from-internal",
      callTimeoutSeconds: 30,
      ticketId: 42,
    });

    const responses = await executeAmiActions(fake.config, [
      [["Action", "Ping"]],
      originate,
    ]);

    expect(fake.received.map((action) => action.get("action"))).toEqual(["Login", "Ping", "Originate"]);
    expect(fake.received[0].get("username")).toBe("helpdesk");
    expect(fake.received[0].get("events")).toBe("off");
    expect(responses).toHaveLength(2);
    expect(responses[1].get("actionid")).toBe("helpdesk-call-fixed-id");
    expect(responses[1].get("message")).toBe("Originate successfully queued");
    expect(fake.received[2].get("channel")).toBe("PJSIP/101");
    expect(fake.received[2].get("exten")).toBe("+74951234567");
    expect(fake.received[2].get("variable")).toBe("HELPDESK_TICKET_ID=42");
  });

  it("supports the public Ping and Originate helpers", async () => {
    const fake = await startAmiServer(() => ({ message: "Pong" }));
    const pong = await pingAmi(fake.config);
    expect(pong.get("message")).toBe("Pong");
    const action: AmiAction = [["Action", "Originate"], ["ActionId", "call-2"], ["Channel", "PJSIP/101"]];
    const originated = await originateAmi(fake.config, action);
    expect(originated.get("actionid")).toBe("call-2");
    expect(fake.received.map((action) => action.get("action"))).toEqual(["Login", "Ping", "Login", "Originate"]);
  });

  it("surfaces AMI authentication failure", async () => {
    const fake = await startAmiServer((action) => action.get("action") === "Login"
      ? { response: "Error", message: "Authentication failed" }
      : { message: "Accepted" });
    await expect(pingAmi(fake.config)).rejects.toThrow("Авторизация AMI отклонена: Authentication failed");
    expect(fake.received).toHaveLength(1);
  });

  it("surfaces provider rejection of Originate", async () => {
    const fake = await startAmiServer((action) => action.get("action") === "Originate"
      ? { response: "Error", message: "Extension unavailable" }
      : { message: "Accepted" });
    await expect(originateAmi(fake.config, [["Action", "Originate"], ["ActionId", "rejected-call"]]))
      .rejects.toThrow("FreePBX отклонил команду: Extension unavailable");
    expect(fake.received.map((action) => action.get("action"))).toEqual(["Login", "Originate"]);
  });
});
