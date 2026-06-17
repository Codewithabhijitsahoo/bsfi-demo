import os
import sqlite3
import uuid
from datetime import datetime
import json
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from dotenv import load_dotenv
import httpx

# Load environment variables from .env in the parent directory
dotenv_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '.env')
load_dotenv(dotenv_path)

DB_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'bfsi_prompts.db')

# Initialize SQLite database schema
def init_db():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS bfsi_prompts (
            id TEXT PRIMARY KEY,
            user_input TEXT NOT NULL,
            report_type TEXT NOT NULL,
            output_format TEXT NOT NULL,
            role TEXT NOT NULL,
            context TEXT NOT NULL,
            task TEXT NOT NULL,
            required_sections TEXT NOT NULL, -- JSON string representation
            tone TEXT NOT NULL,
            final_prompt TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()

init_db()

app = FastAPI(title="BFSI Prompt Craft SQLite Backend")

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class GenerateInput(BaseModel):
    user_input: str
    report_type: str
    output_format: str

class DeleteInput(BaseModel):
    id: str

SYSTEM_PROMPT = """You are a BFSI (Banking, Financial Services, Insurance) prompt engineer.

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

Return ONLY valid JSON. No prose, no code fences."""

async def call_gemini(user_input: str, report_type: str, output_format: str) -> dict:
    gemini_api_key = os.getenv("GEMINI_API_KEY")
    if not gemini_api_key:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY is not configured in the environment.")

    user_message = f"Report Type: {report_type}\nOutput Format: {output_format}\n\nRaw Input:\n{user_input}"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={gemini_api_key}"

    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [{"text": user_message}]
            }
        ],
        "systemInstruction": {
            "parts": [{"text": SYSTEM_PROMPT}]
        },
        "generationConfig": {
            "responseMimeType": "application/json"
        }
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(url, json=payload)
            if res.status_code != 200:
                raise HTTPException(status_code=502, detail=f"Gemini API returned error {res.status_code}: {res.text}")
            
            data = res.json()
            content = data.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text")
            if not content:
                raise HTTPException(status_code=502, detail="Empty response from Gemini API")
            
            try:
                return json.loads(content)
            except json.JSONDecodeError:
                cleaned = content.replace("```json", "").replace("```", "").strip()
                return json.loads(cleaned)
        except Exception as e:
            if isinstance(e, HTTPException):
                raise e
            raise HTTPException(status_code=502, detail=f"Failed to communicate with Gemini API: {str(e)}")

@app.post("/api/generate")
async def generate_prompt(data: GenerateInput):
    # Call Gemini API
    generated = await call_gemini(data.user_input, data.report_type, data.output_format)
    
    # Generate unique ID and current timestamp
    prompt_id = str(uuid.uuid4())
    created_at = datetime.utcnow().isoformat() + "Z"
    
    # Extract fields from Gemini response
    role = generated.get("role", "BFSI Expert")
    context = generated.get("context", "")
    task = generated.get("task", "")
    required_sections = generated.get("required_sections", [])
    tone = generated.get("tone", "")
    final_prompt = generated.get("final_prompt", "")
    
    # Store in local SQLite database
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO bfsi_prompts 
        (id, user_input, report_type, output_format, role, context, task, required_sections, tone, final_prompt, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        prompt_id,
        data.user_input,
        data.report_type,
        data.output_format,
        role,
        context,
        task,
        json.dumps(required_sections),
        tone,
        final_prompt,
        created_at
    ))
    conn.commit()
    conn.close()
    
    return {
        "id": prompt_id,
        "user_input": data.user_input,
        "report_type": data.report_type,
        "output_format": data.output_format,
        "role": role,
        "context": context,
        "task": task,
        "required_sections": required_sections,
        "tone": tone,
        "final_prompt": final_prompt,
        "created_at": created_at
    }

@app.get("/api/history")
async def get_history():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM bfsi_prompts ORDER BY created_at DESC LIMIT 50")
    rows = cursor.fetchall()
    conn.close()
    
    history = []
    for row in rows:
        try:
            req_sections = json.loads(row["required_sections"])
        except Exception:
            req_sections = []
            
        history.append({
            "id": row["id"],
            "user_input": row["user_input"],
            "report_type": row["report_type"],
            "output_format": row["output_format"],
            "role": row["role"],
            "context": row["context"],
            "task": row["task"],
            "required_sections": req_sections,
            "tone": row["tone"],
            "final_prompt": row["final_prompt"],
            "created_at": row["created_at"]
        })
    return history

@app.post("/api/delete")
async def delete_history(data: DeleteInput):
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM bfsi_prompts WHERE id = ?", (data.id,))
    conn.commit()
    deleted_count = cursor.rowcount
    conn.close()
    
    if deleted_count == 0:
        raise HTTPException(status_code=404, detail="Prompt history item not found")
        
    return {"ok": True}
