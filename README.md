# Bug Tracker — Jira-like Issue Tracker

A full-stack starter project matching the supplied project brief: FastAPI, React, JWT authentication, PostgreSQL/Supabase support, projects, team members, issues, Kanban workflow, comments, filters, and screenshot attachments.

## Requirements
- Python 3.10+
- Node.js 18+
- PostgreSQL database (Supabase is recommended; local SQLite is supported for development)

## 1. Backend setup

```bash
cd backend
python -m venv venv
# Windows PowerShell:
venv\Scripts\Activate.ps1
# macOS/Linux:
# source venv/bin/activate
pip install -r requirements.txt
copy .env.example .env
```

Edit `backend/.env`. For Supabase, copy the PostgreSQL connection string from **Supabase → Project Settings → Database → Connection string → URI**. Use the pooler URI if your hosting provider requires IPv4. SQLAlchemy URLs should start with `postgresql+psycopg://`; if Supabase gives `postgresql://`, replace the prefix accordingly. URL-encode special characters in the password.

```env
DATABASE_URL=postgresql+psycopg://postgres:YOUR_PASSWORD@YOUR_HOST:5432/postgres
```

For quick local testing, leave the SQLite example in `.env`.

Start the API:
```bash
uvicorn app.main:app --reload
```
API: http://127.0.0.1:8000  
Swagger docs: http://127.0.0.1:8000/docs

Tables are created automatically on first run. `backend/schema.sql` is also included as a reference schema.

## 2. Frontend setup

Open another terminal:
```bash
cd frontend
npm install
copy .env.example .env
npm run dev
```
Open the Vite URL shown in the terminal (normally http://localhost:5173).

Set `VITE_API_URL` in `frontend/.env` if the API is not running at `http://127.0.0.1:8000`.

## Demo flow
1. Register two accounts in separate browser sessions.
2. Create a project from the Projects page.
3. Add the second account as a project member using their email.
4. Create an issue and assign it to a member.
5. Drag an issue between Kanban columns or use its status selector.
6. Open an issue to add comments and upload a screenshot.

## Roles and permissions
- `admin`: project creator; can manage project members and all project issues.
- `developer`: can view projects they belong to, create/update issues, and comment.
- `viewer`: read-only project access and comments disabled.
- A user who creates a project becomes its admin member.

## Notes
- JWT is used for API authentication; passwords are hashed with bcrypt.
- SQLite is the default local database. Supabase PostgreSQL works by changing `DATABASE_URL`.
- Uploaded files are stored in `backend/uploads` locally. For production, use Supabase Storage or another object store and configure access controls.
- This is a complete runnable project foundation, not a substitute for production security review. Set a strong `SECRET_KEY`, restrict CORS, and use HTTPS before deployment.
