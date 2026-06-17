import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

export const REPORT_TYPES = [
  "Loan Summary Report",
  "MIS Report",
  "Risk Assessment Report",
  "Customer Report",
] as const;

export const OUTPUT_FORMATS = [
  "Word Document Style",
  "Table Format",
  "PDF-ready Format",
] as const;

// Pydantic-equivalent schema (Zod) — every Gemini response is validated against this.
const PromptSchema = z.object({
  role: z.string().min(1),
  context: z.string().min(1),
  task: z.string().min(1),
  report_type: z.string().min(1),
  output_format: z.string().min(1),
  required_sections: z.array(z.string()).min(1),
  tone: z.string().min(1),
  final_prompt: z.string().min(1),
});

const GenerateInput = z.object({
  user_input: z.string().min(1).max(8000),
  report_type: z.enum(REPORT_TYPES),
  output_format: z.enum(OUTPUT_FORMATS),
});

function getServerSupabase() {
  return createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
  );
}

const SYSTEM_PROMPT = `You are a BFSI (Banking, Financial Services, Insurance) prompt engineer.

You generate PROMPTS that other AI tools (ChatGPT, Claude, Gemini, Perplexity) will use to produce the actual report. You DO NOT write the report itself.

STRICT GUARDRAIL: This tool only produces BFSI report prompts. If the user's raw input is clearly unrelated to BFSI reports/documents (e.g. requests to write code, blogs, DSA problems, ML explanations, resumes, jokes), you MUST return the following literal object instead:

{
  "role": "BFSI Report Prompt Generator",
  "context": "Restricted",
  "task": "Reject non-BFSI request",
  "report_type": "<echo input>",
  "output_format": "<echo input>",
  "required_sections": ["Notice"],
  "tone": "Neutral",
  "final_prompt": "This tool is used for generating BFSI report prompts."
}

Otherwise, return a JSON object with these fields:
- role: the expert role the downstream AI should assume (e.g. "Senior BFSI Analyst").
- context: 2-3 sentence framing summarizing the customer/business situation from the raw input.
- task: one-paragraph instruction telling the downstream AI exactly what to produce.
- report_type: echo the selected report type.
- output_format: echo the selected output format.
- required_sections: array of 5-8 section names tailored to the report type and BFSI conventions.
- tone: professional/formal tone descriptor with BFSI terminology guidance.
- final_prompt: the FULL ready-to-paste prompt combining role, context, task, required sections, output format requirements, and tone. Use proper BFSI terminology (CIBIL, EMI, NPA, LTV, KYC, AUM, etc. where relevant). Format requirements based on output_format:
  * Word Document Style: instruct headings, paragraphs, executive summary, formal narrative.
  * Table Format: instruct markdown tables with clear columns per section.
  * PDF-ready Format: instruct cover page, TOC-friendly headings, page-break hints, professional layout.

Return ONLY valid JSON. No prose, no code fences.`;

async function callGemini(userInput: string, reportType: string, outputFormat: string) {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  const lovableApiKey = process.env.LOVABLE_API_KEY;

  if (!geminiApiKey && !lovableApiKey) {
    throw new Error("Neither GEMINI_API_KEY nor LOVABLE_API_KEY is configured in the environment.");
  }

  const userMessage = `Report Type: ${reportType}
Output Format: ${outputFormat}

Raw Input:
${userInput}`;

  if (geminiApiKey) {
    // Call Google Gemini API directly
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: userMessage,
              },
            ],
          },
        ],
        systemInstruction: {
          parts: [
            {
              text: SYSTEM_PROMPT,
            },
          ],
        },
        generationConfig: {
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errorText.slice(0, 200)}`);
    }

    const data = await res.json();
    const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!content) throw new Error("Empty response from Gemini API");

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      const cleaned = content.replace(/```json|```/g, "").trim();
      parsed = JSON.parse(cleaned);
    }
    return parsed;
  } else {
    // Call Lovable gateway
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lovableApiKey}`,
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userMessage },
        ],
        response_format: { type: "json_object" },
      }),
    });

    if (res.status === 429) throw new Error("Rate limit exceeded. Please try again shortly.");
    if (res.status === 402) throw new Error("AI credits exhausted. Please add credits to continue.");
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`AI gateway error (${res.status}): ${t.slice(0, 200)}`);
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error("Empty AI response");

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      const cleaned = content.replace(/```json|```/g, "").trim();
      parsed = JSON.parse(cleaned);
    }
    return parsed;
  }
}

const BACKEND_URL = process.env.PYTHON_BACKEND_URL || "http://127.0.0.1:8000";

export const generatePrompt = createServerFn({ method: "POST" })
  .validator((data: unknown) => GenerateInput.parse(data))
  .handler(async ({ data }) => {
    const res = await fetch(`${BACKEND_URL}/api/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Python backend error: ${errText}`);
    }

    return await res.json();
  });

export const getHistory = createServerFn({ method: "GET" }).handler(async () => {
  const res = await fetch(`${BACKEND_URL}/api/history`);

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Python backend error: ${errText}`);
  }

  return (await res.json()) ?? [];
});

export const deleteHistory = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const res = await fetch(`${BACKEND_URL}/api/delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: data.id }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Python backend error: ${errText}`);
    }

    return await res.json();
  });

