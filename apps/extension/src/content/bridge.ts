// Content-script side of the protocol. Content scripts never import Firebase or core models; they only
// send text to the service worker and receive verdicts (no detected names ever come back).

import { send, type CheckResponse, type ExplainResponse, type FeedbackResponse, type Site } from "../lib/messages.ts";

export function checkMessage(site: Site, id: string, text: string): Promise<CheckResponse> {
  return send({ type: "check", id: `${site}:${id}`, text, site });
}

export function explainMessage(site: Site, id: string): Promise<ExplainResponse> {
  return send({ type: "explain", id: `${site}:${id}` });
}

export function sendFeedback(site: Site, id: string, notScam: boolean): Promise<FeedbackResponse> {
  return send({ type: "feedback", id: `${site}:${id}`, notScam });
}
