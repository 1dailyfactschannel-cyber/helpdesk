import { describe, expect, it } from "vitest";
import {
  buildOriginateAction,
  cleanProviderMessage,
  normalizeDestination,
  parseAmiMessage,
  serializeAmiAction,
} from "./telephony";

describe("telephony domain", () => {
  it("normalizes common phone formatting while preserving a leading plus", () => {
    expect(normalizeDestination(" +7 (495) 123-45-67 ")).toBe("+74951234567");
    expect(normalizeDestination("8 (800) 555-35-55")).toBe("88005553555");
  });

  it.each(["12", "+", "+7 123\r\nAction: Hangup", "12+34", "abc", "+1".repeat(21)])(
    "rejects an invalid or injected destination: %j",
    (value) => {
      expect(() => normalizeDestination(value)).toThrow();
    },
  );

  it("builds a two-leg PJSIP Originate action with ticket correlation", () => {
    expect(buildOriginateAction({
      actionId: "call-42",
      operatorExtension: "101",
      destination: "+74951234567",
      dialContext: "from-internal",
      callerId: "74950000000",
      callTimeoutSeconds: 30,
      ticketId: 42,
    })).toEqual([
      ["Action", "Originate"],
      ["ActionId", "call-42"],
      ["Channel", "PJSIP/101"],
      ["Context", "from-internal"],
      ["Exten", "+74951234567"],
      ["Priority", "1"],
      ["Timeout", "30000"],
      ["Async", "true"],
      ["Account", "helpdesk-42"],
      ["Variable", "HELPDESK_TICKET_ID=42"],
      ["CallerID", "74950000000"],
    ]);
  });

  it("serializes AMI actions with CRLF and a terminating empty line", () => {
    expect(serializeAmiAction([["Action", "Ping"], ["ActionId", "ping-1"]]))
      .toBe("Action: Ping\r\nActionId: ping-1\r\n\r\n");
  });

  it.each([
    { fields: [["Action", "Ping\r\nAction: Hangup"]] },
    { fields: [["Action", "Ping\n"]] },
    { fields: [["Action", "Ping\0"]] },
    { fields: [["Action:Bad", "Ping"]] },
  ] as Array<{ fields: Array<[string, string]> }>)("rejects AMI key and value injection", ({ fields }) => {
    expect(() => serializeAmiAction(fields)).toThrow("Недопустимое значение параметра AMI");
  });

  it("parses fields case-insensitively and ignores malformed lines", () => {
    const message = parseAmiMessage("Response: Success\r\nActionID: call-42\r\nMessage: Originate successfully queued\r\nbroken");
    expect(message.get("response")).toBe("Success");
    expect(message.get("actionid")).toBe("call-42");
    expect(message.get("message")).toBe("Originate successfully queued");
  });

  it("sanitizes provider messages and applies a fallback", () => {
    expect(cleanProviderMessage("Failed\r\nAction: Hangup\0", "Ошибка")).toBe("Failed Action: Hangup");
    expect(cleanProviderMessage("", "Команда принята")).toBe("Команда принята");
    expect(cleanProviderMessage("x".repeat(400), "Ошибка")).toHaveLength(300);
  });
});
