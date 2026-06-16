import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Loader2, Sparkles, Trash2, History, FileText, ClipboardCheck } from "lucide-react";
import {
  generatePrompt,
  getHistory,
  deleteHistory,
  REPORT_TYPES,
  OUTPUT_FORMATS,
} from "@/lib/bfsi.functions";

const historyQO = queryOptions({
  queryKey: ["bfsi-history"],
  queryFn: () => getHistory(),
});

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "BFSI Report Prompt Generator" },
      {
        name: "description",
        content:
          "Turn raw banking, financial services, and insurance notes into professional, ready-to-paste AI prompts for ChatGPT, Claude, Gemini, or Perplexity.",
      },
      { property: "og:title", content: "BFSI Report Prompt Generator" },
      {
        property: "og:description",
        content: "Generate professional prompts for BFSI reports in seconds.",
      },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(historyQO),
  component: Index,
  errorComponent: ({ error, reset }) => {
    const router = useRouter();
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="card-surface p-8 max-w-md text-center">
          <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
          <p className="text-sm text-muted-foreground mb-4">{error.message}</p>
          <button
            className="btn-primary"
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            Try again
          </button>
        </div>
      </div>
    );
  },
  notFoundComponent: () => <div className="p-10">Not found</div>,
});

const PLACEHOLDER = `Customer applied for a home loan of ₹25 lakh.
Annual income ₹12 lakh.
Credit score 780.
Loan tenure 20 years.`;

function Index() {
  const qc = useQueryClient();
  const historyQuery = useQuery(historyQO);
  const generateFn = useServerFn(generatePrompt);
  const deleteFn = useServerFn(deleteHistory);

  const [userInput, setUserInput] = useState("");
  const [reportType, setReportType] = useState<(typeof REPORT_TYPES)[number]>(REPORT_TYPES[0]);
  const [outputFormat, setOutputFormat] = useState<(typeof OUTPUT_FORMATS)[number]>(
    OUTPUT_FORMATS[0],
  );
  const [outputPrompt, setOutputPrompt] = useState("");

  const generateMut = useMutation({
    mutationFn: () =>
      generateFn({
        data: { user_input: userInput, report_type: reportType, output_format: outputFormat },
      }),
    onSuccess: (row) => {
      setOutputPrompt(row.final_prompt);
      qc.invalidateQueries({ queryKey: ["bfsi-history"] });
      toast.success("Prompt generated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bfsi-history"] });
      toast.success("Deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleCopy = async () => {
    if (!outputPrompt) return;
    await navigator.clipboard.writeText(outputPrompt);
    toast.success("Prompt copied to clipboard");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!userInput.trim()) {
      toast.error("Please enter some input first");
      return;
    }
    generateMut.mutate();
  };

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="border-b border-border bg-card">
        <div className="max-w-6xl mx-auto px-6 py-8">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <h1 className="text-3xl md:text-4xl font-bold text-foreground">
              BFSI Report Prompt Generator
            </h1>
          </div>
          <p className="text-muted-foreground text-base md:text-lg max-w-3xl">
            Generate professional prompts for banking, financial services, and insurance reports.
            Paste the output into ChatGPT, Claude, Gemini, or Perplexity to create the final report.
          </p>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 grid gap-6 lg:grid-cols-5">
        {/* Input + Output column */}
        <section className="lg:col-span-3 space-y-6">
          <form onSubmit={handleSubmit} className="card-surface p-6 space-y-5">
            <div>
              <label className="text-sm font-semibold text-foreground mb-2 flex items-center gap-2">
                <FileText className="w-4 h-4" /> Raw input
              </label>
              <textarea
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder={PLACEHOLDER}
                rows={9}
                className="field font-mono text-sm leading-relaxed resize-y"
              />
              <p className="text-xs text-muted-foreground mt-1.5">
                Free text, bullet points, figures, or observations — messy is fine.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-semibold text-foreground mb-2 block">
                  Report type
                </label>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as typeof reportType)}
                  className="field"
                >
                  {REPORT_TYPES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-sm font-semibold text-foreground mb-2 block">
                  Output format
                </label>
                <select
                  value={outputFormat}
                  onChange={(e) => setOutputFormat(e.target.value as typeof outputFormat)}
                  className="field"
                >
                  {OUTPUT_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={generateMut.isPending}
              className="btn-primary w-full sm:w-auto"
            >
              {generateMut.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Generating…
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" /> Generate Prompt
                </>
              )}
            </button>
          </form>

          <div className="card-surface p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-primary" /> Generated prompt
              </h2>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!outputPrompt}
                className="btn-ghost disabled:opacity-50"
              >
                <Copy className="w-4 h-4" /> Copy Prompt
              </button>
            </div>
            <textarea
              value={outputPrompt}
              onChange={(e) => setOutputPrompt(e.target.value)}
              placeholder="Your generated prompt will appear here. It's editable — tweak it before copying."
              rows={14}
              className="field font-mono text-sm leading-relaxed resize-y"
            />
          </div>
        </section>

        {/* History column */}
        <aside className="lg:col-span-2">
          <div className="card-surface p-6 lg:sticky lg:top-6">
            <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <History className="w-5 h-5 text-primary" /> History
            </h2>
            <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
              {historyQuery.data && historyQuery.data.length === 0 && (
                <p className="text-sm text-muted-foreground">No prompts yet.</p>
              )}
              {historyQuery.data?.map((row) => (
                <article
                  key={row.id}
                  className="border border-border rounded-lg p-3 bg-muted/40 hover:bg-muted transition-colors"
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <span className="text-xs font-semibold text-primary uppercase tracking-wide">
                      {row.report_type}
                    </span>
                    <button
                      onClick={() => deleteMut.mutate(row.id)}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                      aria-label="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground mb-2 line-clamp-2">
                    {row.user_input}
                  </p>
                  <details className="text-xs">
                    <summary className="cursor-pointer text-foreground/80 hover:text-foreground font-medium">
                      View prompt
                    </summary>
                    <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-foreground/90 bg-card p-2 rounded border border-border max-h-48 overflow-y-auto">
                      {row.final_prompt}
                    </pre>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(row.final_prompt);
                        toast.success("Copied");
                      }}
                      className="mt-2 text-primary hover:underline text-xs"
                    >
                      Copy this prompt
                    </button>
                  </details>
                  <p className="text-[10px] text-muted-foreground mt-2">
                    {new Date(row.created_at).toLocaleString()}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </aside>
      </main>

      <footer className="text-center text-xs text-muted-foreground py-8 px-6">
        Output is always a prompt — never the actual report. Use the prompt with ChatGPT, Claude,
        Gemini, or Perplexity to generate your report.
      </footer>
    </div>
  );
}
