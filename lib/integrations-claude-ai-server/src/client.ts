import Anthropic from "@anthropic-ai/sdk";

// AI features are optional: without ANTHROPIC_API_KEY the app still runs,
// and citation scores are simply not generated.
export const aiEnabled = Boolean(process.env.ANTHROPIC_API_KEY);

// Reads ANTHROPIC_API_KEY from the environment.
export const anthropic: Anthropic | null = aiEnabled ? new Anthropic() : null;
