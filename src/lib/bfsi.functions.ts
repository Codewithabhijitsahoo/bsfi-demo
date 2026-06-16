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
  const apiKey = process.env.LOVABLE_API_KEY;
  if (!apiKey) throw new Error("AI gateway not configured");

  const userMessage = `Report Type: ${reportType}
Output Format: ${outputFormat}

Raw Input:
${userInput}`;

  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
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
    // Strip code fences if model added them anyway
    const cleaned = content.replace(/```json|```/g, "").trim();
    parsed = JSON.parse(cleaned);
  }
  return parsed;
}

export const generatePrompt = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => GenerateInput.parse(data))
  .handler(async ({ data }) => {
    const raw = await callGemini(data.user_input, data.report_type, data.output_format);
    const validated = PromptSchema.parse(raw);

    const supabase = getServerSupabase();
    const { data: inserted, error } = await supabase
      .from("bfsi_prompts")
      .insert({
        user_input: data.user_input,
        report_type: data.report_type,
        output_format: data.output_format,
        role: validated.role,
        context: validated.context,
        task: validated.task,
        required_sections: validated.required_sections,
        tone: validated.tone,
        final_prompt: validated.final_prompt,
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return inserted;
  });

export const getHistory = createServerFn({ method: "GET" }).handler(async () => {
  const supabase = getServerSupabase();
  const { data, error } = await supabase
    .from("bfsi_prompts")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return data ?? [];
});

export const deleteHistory = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const supabase = getServerSupabase();
    const { error } = await supabase.from("bfsi_prompts").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
