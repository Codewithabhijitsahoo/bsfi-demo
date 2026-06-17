# BFSI Prompt Craft

BFSI Prompt Craft is a specialized prompt engineering application designed for Banking, Financial Services, and Insurance (BFSI) workflows. It transforms raw, messy financial notes (e.g., loan applications, customer profiles, risk metrics, or profit margins) into highly structured, professional prompts tailored for downstream AI models (like ChatGPT, Claude, Gemini, or Perplexity) to generate full reports.

---

## System Architecture & Workflow

The application operates as a decoupled client-server architecture with a local database:

```mermaid
graph TD
    A[React/Vite Frontend] <-->|Server Functions RPC| B[TanStack Start Server]
    B <-->|HTTP API / JSON| C[Python FastAPI Backend]
    C <-->|Local Queries| D[(SQLite3 Database)]
    C <-->|REST API| E[Google Gemini API]
```

### Detailed Sequence Diagram

The following sequence diagram outlines the detailed lifecycle of a prompt generation request:

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Browser)
    participant UI as React UI (index.tsx)
    participant Node as TanStack Server Fn (bfsi.functions.ts)
    participant FastAPI as Python FastAPI (main.py)
    participant SQLite as SQLite3 (bfsi_prompts.db)
    participant Gemini as Google Gemini API

    User->>UI: Enter raw notes & click "Generate Prompt"
    UI->>Node: generateFn({ user_input, report_type, output_format })
    Node->>FastAPI: POST /api/generate (JSON payload)
    FastAPI->>Gemini: POST generateContent (System Prompt + User Input)
    Gemini-->>FastAPI: Structured JSON Response
    FastAPI->>SQLite: INSERT prompt record (SQLite database query)
    SQLite-->>FastAPI: Confirm insert
    FastAPI-->>Node: Return inserted prompt details (JSON)
    Node-->>UI: Return result object
    UI->>UI: Update output textarea & invalidate Query Cache
    UI->>Node: getHistory()
    Node->>FastAPI: GET /api/history
    FastAPI->>SQLite: SELECT * FROM bfsi_prompts ORDER BY ...
    SQLite-->>FastAPI: Return rows
    FastAPI-->>Node: Return history list (JSON)
    Node-->>UI: Return history list
    UI->>User: Display generated prompt & update History panel
```

1. **User Interaction (Frontend)**: The user enters raw financial text on the React frontend, selects a report type, and chooses the output format.
2. **Server Function Proxy**: The request is processed by TanStack Start's server functions (configured in `src/lib/bfsi.functions.ts`), which acts as an RPC gateway.
3. **Python FastAPI Backend**: The server function makes a request to a local Python FastAPI service (running on `http://127.0.0.1:8000`).
4. **AI Generation (Gemini)**: The FastAPI server invokes the Gemini 2.5 Flash model directly, enforcing structured prompt guidelines (using system instructions and response MIME formats).
5. **Local Persistence (SQLite3)**: Upon receiving the response from Gemini, the Python backend inserts a new record with the prompt details (roles, sections, tone, inputs, and timestamps) into a local `bfsi_prompts.db` SQLite3 database.
6. **Data Return & Rendering**: The inserted database record is returned to the client and dynamically updated in the **History** side panel.

---

## Setup & Running the Application

### 1. Prerequisites
Ensure you have the following installed on your machine:
* [Node.js](https://nodejs.org/) (v18+ recommended)
* [Python 3.10+](https://www.python.org/)

### 2. Configure Environment Variables
Create a `.env` file in the root directory and specify your Google Gemini API Key:
```env
GEMINI_API_KEY="your-gemini-api-key-here"
```

---

### 3. Running the Python Backend (FastAPI + SQLite3)

1. Navigate to the root directory and create a Python virtual environment:
   ```bash
   python -m venv .venv
   ```

2. Activate the virtual environment:
   * **Windows (PowerShell)**:
     ```powershell
     .venv\Scripts\Activate.ps1
     ```
   * **Windows (Command Prompt)**:
     ```cmd
     .venv\Scripts\activate.bat
     ```
   * **Linux/macOS/Git Bash**:
     ```bash
     source .venv/bin/activate
     ```

3. Install the required backend dependencies:
   ```bash
   pip install -r backend/requirements.txt
   ```

4. Run the FastAPI server:
   ```bash
   uvicorn backend.main:app --port 8000 --reload
   ```
   *Note: This automatically creates the local SQLite3 database `bfsi_prompts.db` in your root folder.*

---

### 4. Running the Frontend (Vite + TanStack Start)

1. Open a new terminal window at the project root.
2. Install npm dependencies:
   ```bash
   npm install
   ```
3. Run the development server:
   ```bash
   npm run dev
   ```
4. Access the web app in your browser at **[http://localhost:8080/](http://localhost:8080/)**.

---

## Technology Stack

* **Frontend**: React, TanStack Start (for routing, loading, and server functions), Tailwind CSS, Lucide icons.
* **Backend**: FastAPI (Python), Uvicorn (ASGI server), httpx.
* **Database**: Local SQLite3 (relational local storage, no docker or remote service needed).
* **AI Model**: Google Gemini 2.5 Flash (direct integration via REST API).
