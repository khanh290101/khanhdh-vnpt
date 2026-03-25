import {setGlobalOptions} from "firebase-functions/v2";
import {onRequest} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import {answerQuestionFlow, apiKey, classifyRecordFlow} from "./genkit-sample.js";

setGlobalOptions({maxInstances: 10});

export const appApi = onRequest(
  {
    secrets: [apiKey],
  },
  async (request, response) => {
    response.set("Access-Control-Allow-Origin", "*");
    response.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.set("Access-Control-Allow-Headers", "Content-Type");

    if (request.method === "OPTIONS") {
      response.status(204).send("");
      return;
    }

    if (request.method !== "POST") {
      response.status(405).json({error: "Method not allowed"});
      return;
    }

    try {
      if (request.path === "/classify") {
        const rawInput = String(request.body?.rawInput || "").trim();
        if (!rawInput) {
          response.status(400).json({error: "rawInput is required"});
          return;
        }

        const result = await classifyRecordFlow.run({rawInput}, {});
        response.json(result.result);
        return;
      }

      if (request.path === "/chat") {
        const question = String(request.body?.question || "").trim();
        const candidates = Array.isArray(request.body?.candidates) ? request.body.candidates : [];
        if (!question) {
          response.status(400).json({error: "question is required"});
          return;
        }

        const result = await answerQuestionFlow.run({question, candidates}, {});
        response.json(result.result);
        return;
      }

      response.status(404).json({error: "Not found"});
    } catch (error) {
      logger.error("Genkit backend request failed", error);
      response.status(500).json({
        error: error instanceof Error ? error.message : "Unknown backend error",
      });
    }
  },
);
