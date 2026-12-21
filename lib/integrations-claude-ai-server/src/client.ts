import Anthropic from "@anthropic-ai/sdk";

if (!process.env.ANTHROPIC_API_KEY) {
  throw new Error("ANTHROPIC_API_KEY must be set.");
}

// Reads ANTHROPIC_API_KEY from the environment.
export const anthropic = new Anthropic();
