import type { IncomingMessage, ServerResponse } from "http";
import app from "../artifacts/api-server/src/app";
import { bootstrap } from "../artifacts/api-server/src/bootstrap";

// Vercel runs this file as a serverless function for every /api/* request.
// bootstrap() is idempotent, so calling it on each cold start is safe.
void bootstrap();

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

export default function handler(req: IncomingMessage, res: ServerResponse) {
  // Express routes are mounted under /api, so make sure the path always carries it.
  if (!req.url?.startsWith("/api")) {
    req.url = `/api${req.url ?? ""}`;
  }
  return (app as unknown as Handler)(req, res);
}
