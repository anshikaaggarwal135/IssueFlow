import os
import uuid
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from . import models as m, schemas as s
from .auth import current_user, hash_password, make_token, verify_password
from .config import settings
from .database import Base, engine, get_db

# create_all only creates tables that do not exist. It does not drop or reset
# existing users, projects, issues, comments, attachments, or memberships.
Base.metadata.create_all(bind=engine)
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)

app = FastAPI(
    title="IssueFlow API",
    version="2.0.0",
    description="Issue tracking, project analytics, activity history, notifications and Kanban API",
)
origins = [
    x.strip()
    for x in settings.CORS_ORIGINS.split(",")
    if x.strip()
]

# Allow the deployed Vercel frontend
vercel_origin = "https://issue-flow-fawn.vercel.app"

if vercel_origin not in origins:
    origins.append(vercel_origin)
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")

STATUSES = ("todo", "in_progress", "in_review", "done")
PRIORITIES = ("low", "medium", "high", "critical")
ISSUE_TYPES = ("bug", "task", "feature")
ROLES = ("admin", "developer", "viewer")


def member(db: Session, project_id: int, user_id: int):
    return db.query(m.ProjectMember).filter_by(project_id=project_id, user_id=user_id).first()


def require_project(db: Session, project_id: int, user: m.User):
    access = member(db, project_id, user.id)
    if not access:
        raise HTTPException(403, "You are not a member of this project")
    return access


def require_editor(db: Session, project_id: int, user: m.User):
    access = require_project(db, project_id, user)
    if access.role == "viewer":
        raise HTTPException(403, "Viewers have read-only access")
    return access


def issue_access(db: Session, issue_id: int, user: m.User):
    issue = db.get(m.Issue, issue_id)
    if not issue:
        raise HTTPException(404, "Issue not found")
    require_project(db, issue.project_id, user)
    return issue


def issue_dict(db: Session, issue: m.Issue):
    reporter = db.get(m.User, issue.reporter_id)
    assignee = db.get(m.User, issue.assignee_id) if issue.assignee_id else None
    return {
        "id": issue.id,
        "project_id": issue.project_id,
        "title": issue.title,
        "description": issue.description,
        "issue_type": issue.issue_type,
        "priority": issue.priority,
        "status": issue.status,
        "reporter_id": issue.reporter_id,
        "reporter_name": reporter.name if reporter else "",
        "assignee_id": issue.assignee_id,
        "assignee_name": assignee.name if assignee else None,
        "created_at": issue.created_at,
        "updated_at": issue.updated_at,
    }


def record_activity(
    db: Session,
    *,
    project_id: int,
    actor: m.User,
    action: str,
    summary: str,
    issue: m.Issue | None = None,
    issue_title: str | None = None,
):
    db.add(
        m.ActivityLog(
            project_id=project_id,
            issue_id=issue.id if issue else None,
            issue_title=issue.title if issue else issue_title,
            actor_id=actor.id,
            actor_name=actor.name,
            action=action,
            summary=summary,
        )
    )


def notify_users(
    db: Session,
    user_ids,
    *,
    actor: m.User,
    project_id: int,
    issue: m.Issue | None,
    notification_type: str,
    message: str,
):
    for user_id in set(user_ids):
        if user_id and user_id != actor.id:
            db.add(
                m.Notification(
                    user_id=user_id,
                    project_id=project_id,
                    issue_id=issue.id if issue else None,
                    issue_title=issue.title if issue else None,
                    actor_id=actor.id,
                    notification_type=notification_type,
                    message=message,
                )
            )


def issue_watchers(issue: m.Issue):
    return {issue.reporter_id, issue.assignee_id} - {None}


def activity_dict(row: m.ActivityLog):
    return {
        "id": row.id,
        "project_id": row.project_id,
        "issue_id": row.issue_id,
        "issue_title": row.issue_title,
        "actor_id": row.actor_id,
        "actor_name": row.actor_name,
        "action": row.action,
        "summary": row.summary,
        "created_at": row.created_at,
    }


@app.get("/")
def root():
    return {"message": "IssueFlow API is running", "docs": "/docs"}


@app.get("/api/health")
def health():
    return {"success": True, "message": "API healthy"}


# Authentication
@app.post("/api/auth/register", response_model=s.TokenOut, status_code=201)
def register(data: s.RegisterIn, db: Session = Depends(get_db)):
    email = data.email.lower()
    if db.query(m.User).filter(m.User.email == email).first():
        raise HTTPException(409, "Email already registered")
    user = m.User(name=data.name.strip(), email=email, password_hash=hash_password(data.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"access_token": make_token(user.id), "user": user}


@app.post("/api/auth/login", response_model=s.TokenOut)
def login(data: s.LoginIn, db: Session = Depends(get_db)):
    user = db.query(m.User).filter(m.User.email == data.email.lower()).first()
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")
    return {"access_token": make_token(user.id), "user": user}


@app.get("/api/auth/me", response_model=s.UserOut)
def me(user: m.User = Depends(current_user)):
    return user


@app.get("/api/users")
def users(q: str = "", db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    rows = (
        db.query(m.User)
        .filter(or_(m.User.name.ilike(f"%{q}%"), m.User.email.ilike(f"%{q}%")))
        .limit(30)
        .all()
    )
    return [{"id": row.id, "name": row.name, "email": row.email} for row in rows]


# Projects and membership
@app.get("/api/projects")
def list_projects(db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    memberships = db.query(m.ProjectMember).filter_by(user_id=user.id).all()
    ids = [row.project_id for row in memberships]
    if not ids:
        return []
    role_by_project = {row.project_id: row.role for row in memberships}
    projects = db.query(m.Project).filter(m.Project.id.in_(ids)).order_by(m.Project.created_at.desc()).all()
    return [
        {
            "id": project.id,
            "name": project.name,
            "key": project.key,
            "description": project.description,
            "role": role_by_project[project.id],
        }
        for project in projects
    ]


@app.post("/api/projects", status_code=201)
def create_project(data: s.ProjectIn, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    key = data.key.upper().strip()
    if db.query(m.Project).filter_by(key=key).first():
        raise HTTPException(409, "Project key already exists")
    project = m.Project(name=data.name.strip(), key=key, description=data.description, owner_id=user.id)
    db.add(project)
    db.flush()
    db.add(m.ProjectMember(project_id=project.id, user_id=user.id, role="admin"))
    record_activity(
        db,
        project_id=project.id,
        actor=user,
        action="project_created",
        summary=f"created project {project.name}",
    )
    db.commit()
    db.refresh(project)
    return {
        "id": project.id,
        "name": project.name,
        "key": project.key,
        "description": project.description,
        "role": "admin",
    }


@app.get("/api/projects/{project_id}")
def project_detail(project_id: int, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    access = require_project(db, project_id, user)
    project = db.get(m.Project, project_id)
    return {
        "id": project.id,
        "name": project.name,
        "key": project.key,
        "description": project.description,
        "role": access.role,
    }


@app.get("/api/projects/{project_id}/members")
def project_members(project_id: int, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    require_project(db, project_id, user)
    rows = db.query(m.ProjectMember).filter_by(project_id=project_id).all()
    return [
        {"id": row.user.id, "name": row.user.name, "email": row.user.email, "role": row.role}
        for row in rows
    ]


@app.post("/api/projects/{project_id}/members", status_code=201)
def add_member(project_id: int, data: s.MemberIn, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    access = require_project(db, project_id, user)
    if access.role != "admin":
        raise HTTPException(403, "Only project admins can manage members")
    if data.role not in ROLES:
        raise HTTPException(422, "Role must be admin, developer, or viewer")
    target = db.query(m.User).filter_by(email=data.email.lower()).first()
    if not target:
        raise HTTPException(404, "No account found for this email")
    if member(db, project_id, target.id):
        raise HTTPException(409, "User is already a project member")
    db.add(m.ProjectMember(project_id=project_id, user_id=target.id, role=data.role))
    project = db.get(m.Project, project_id)
    record_activity(
        db,
        project_id=project_id,
        actor=user,
        action="member_added",
        summary=f"added {target.name} to the project as {data.role}",
    )
    notify_users(
        db,
        [target.id],
        actor=user,
        project_id=project_id,
        issue=None,
        notification_type="project_member",
        message=f"{user.name} added you to {project.name} as {data.role}",
    )
    db.commit()
    return {"success": True, "message": "Member added"}


@app.patch("/api/projects/{project_id}/members/{member_user_id}")
def update_member_role(
    project_id: int,
    member_user_id: int,
    data: s.MemberIn,
    db: Session = Depends(get_db),
    user: m.User = Depends(current_user),
):
    access = require_project(db, project_id, user)
    if access.role != "admin":
        raise HTTPException(403, "Only project admins can change member roles")
    if data.role not in ROLES:
        raise HTTPException(422, "Invalid role")
    target = member(db, project_id, member_user_id)
    if not target:
        raise HTTPException(404, "Project member not found")
    if target.user_id == user.id and data.role != "admin":
        raise HTTPException(400, "You cannot remove your own admin role")
    old_role = target.role
    target.role = data.role
    project = db.get(m.Project, project_id)
    record_activity(
        db,
        project_id=project_id,
        actor=user,
        action="member_role_updated",
        summary=f"changed {target.user.name}'s role from {old_role} to {data.role}",
    )
    notify_users(
        db,
        [target.user_id],
        actor=user,
        project_id=project_id,
        issue=None,
        notification_type="project_member",
        message=f"Your role in {project.name} was changed to {data.role}",
    )
    db.commit()
    return {"success": True, "message": "Member role updated successfully", "role": target.role}


# Issues: searchable and filterable by text, status, priority, type, assignee and date.
@app.get("/api/projects/{project_id}/issues")
def list_issues(
    project_id: int,
    q: str = "",
    status: str = "",
    priority: str = "",
    issue_type: str = "",
    assignee_id: int | None = None,
    created_after: date | None = None,
    created_before: date | None = None,
    sort_by: str = "updated_at",
    sort_order: str = "desc",
    db: Session = Depends(get_db),
    user: m.User = Depends(current_user),
):
    require_project(db, project_id, user)
    query = db.query(m.Issue).filter(m.Issue.project_id == project_id)
    if q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(or_(m.Issue.title.ilike(term), m.Issue.description.ilike(term)))
    if status:
        if status not in STATUSES:
            raise HTTPException(422, "Invalid status filter")
        query = query.filter(m.Issue.status == status)
    if priority:
        if priority not in PRIORITIES:
            raise HTTPException(422, "Invalid priority filter")
        query = query.filter(m.Issue.priority == priority)
    if issue_type:
        if issue_type not in ISSUE_TYPES:
            raise HTTPException(422, "Invalid issue type filter")
        query = query.filter(m.Issue.issue_type == issue_type)
    if assignee_id is not None:
        query = query.filter(m.Issue.assignee_id.is_(None) if assignee_id == 0 else m.Issue.assignee_id == assignee_id)
    if created_after:
        start = datetime.combine(created_after, time.min)
        query = query.filter(m.Issue.created_at >= start)
    if created_before:
        end = datetime.combine(created_before + timedelta(days=1), time.min)
        query = query.filter(m.Issue.created_at < end)
    if created_after and created_before and created_after > created_before:
        raise HTTPException(422, "Start date must be on or before end date")
    sort_columns = {
        "updated_at": m.Issue.updated_at,
        "created_at": m.Issue.created_at,
        "priority": m.Issue.priority,
        "title": m.Issue.title,
    }
    sort_column = sort_columns.get(sort_by, m.Issue.updated_at)
    query = query.order_by(sort_column.asc() if sort_order == "asc" else sort_column.desc())
    return [issue_dict(db, issue) for issue in query.all()]


@app.post("/api/projects/{project_id}/issues", status_code=201)
def create_issue(project_id: int, data: s.IssueIn, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    require_editor(db, project_id, user)
    if data.status not in STATUSES:
        raise HTTPException(422, "Invalid status")
    if data.priority not in PRIORITIES:
        raise HTTPException(422, "Invalid priority")
    if data.issue_type not in ISSUE_TYPES:
        raise HTTPException(422, "Invalid issue type")
    if data.assignee_id and not member(db, project_id, data.assignee_id):
        raise HTTPException(422, "Assignee must be a project member")
    issue = m.Issue(project_id=project_id, reporter_id=user.id, **data.model_dump())
    db.add(issue)
    db.flush()
    record_activity(
        db,
        project_id=project_id,
        actor=user,
        action="issue_created",
        summary=f"created issue {issue.title}",
        issue=issue,
    )
    if issue.assignee_id:
        notify_users(
            db,
            [issue.assignee_id],
            actor=user,
            project_id=project_id,
            issue=issue,
            notification_type="issue_assigned",
            message=f"{user.name} assigned you to {issue.title}",
        )
    db.commit()
    db.refresh(issue)
    return issue_dict(db, issue)


@app.patch("/api/issues/{issue_id}")
def update_issue(issue_id: int, data: s.IssuePatch, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    issue = issue_access(db, issue_id, user)
    require_editor(db, issue.project_id, user)
    changes = data.model_dump(exclude_unset=True)
    if not changes:
        return issue_dict(db, issue)
    if changes.get("status") is not None and changes["status"] not in STATUSES:
        raise HTTPException(422, "Invalid status")
    if changes.get("priority") is not None and changes["priority"] not in PRIORITIES:
        raise HTTPException(422, "Invalid priority")
    if changes.get("issue_type") is not None and changes["issue_type"] not in ISSUE_TYPES:
        raise HTTPException(422, "Invalid issue type")
    if changes.get("assignee_id") and not member(db, issue.project_id, changes["assignee_id"]):
        raise HTTPException(422, "Assignee must be a project member")

    labels = {
        "title": "title",
        "description": "description",
        "issue_type": "type",
        "priority": "priority",
        "status": "status",
        "assignee_id": "assignee",
    }
    old_assignee_id = issue.assignee_id
    changed_summaries = []
    for field, new_value in changes.items():
        old_value = getattr(issue, field)
        if old_value == new_value:
            continue
        if field == "assignee_id":
            old_user = db.get(m.User, old_value) if old_value else None
            new_user = db.get(m.User, new_value) if new_value else None
            summary = f"changed assignee from {old_user.name if old_user else 'Unassigned'} to {new_user.name if new_user else 'Unassigned'}"
            action = "assignee_changed"
        elif field == "status":
            summary = f"changed status from {str(old_value).replace('_', ' ')} to {str(new_value).replace('_', ' ')}"
            action = "status_changed"
        else:
            summary = f"updated {labels.get(field, field)}"
            action = "issue_updated"
        setattr(issue, field, new_value)
        changed_summaries.append(summary)
        record_activity(
            db,
            project_id=issue.project_id,
            actor=user,
            action=action,
            summary=summary,
            issue=issue,
        )

    if not changed_summaries:
        return issue_dict(db, issue)

    watchers = issue_watchers(issue)
    new_assignment = issue.assignee_id and issue.assignee_id != old_assignee_id
    if new_assignment:
        watchers.discard(issue.assignee_id)
    notify_users(
        db,
        watchers,
        actor=user,
        project_id=issue.project_id,
        issue=issue,
        notification_type="issue_updated",
        message=f"{user.name} updated {issue.title}: {', '.join(changed_summaries)}",
    )
    if new_assignment:
        notify_users(
            db,
            [issue.assignee_id],
            actor=user,
            project_id=issue.project_id,
            issue=issue,
            notification_type="issue_assigned",
            message=f"{user.name} assigned you to {issue.title}",
        )
    db.commit()
    db.refresh(issue)
    return issue_dict(db, issue)


@app.delete("/api/issues/{issue_id}")
def delete_issue(issue_id: int, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    issue = issue_access(db, issue_id, user)
    access = require_project(db, issue.project_id, user)
    if access.role != "admin":
        raise HTTPException(403, "Only project admins can delete issues")
    title = issue.title
    project_id = issue.project_id
    # Preserve the audit trail while removing references to the deleted issue.
    db.query(m.ActivityLog).filter_by(issue_id=issue.id).update({m.ActivityLog.issue_id: None})
    db.query(m.Notification).filter_by(issue_id=issue.id).update({m.Notification.issue_id: None})
    record_activity(
        db,
        project_id=project_id,
        actor=user,
        action="issue_deleted",
        summary=f"deleted issue {title}",
        issue_title=title,
    )
    notify_users(
        db,
        issue_watchers(issue),
        actor=user,
        project_id=project_id,
        issue=None,
        notification_type="issue_deleted",
        message=f"{user.name} deleted issue {title}",
    )
    db.delete(issue)
    db.commit()
    return {"success": True, "message": "Issue deleted successfully"}


# Issue comments and attachments
@app.get("/api/issues/{issue_id}/comments")
def comments(issue_id: int, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    issue_access(db, issue_id, user)
    rows = db.query(m.Comment).filter_by(issue_id=issue_id).order_by(m.Comment.created_at.asc()).all()
    return [
        {
            "id": row.id,
            "body": row.body,
            "author": db.get(m.User, row.author_id).name,
            "author_id": row.author_id,
            "created_at": row.created_at,
        }
        for row in rows
    ]


@app.post("/api/issues/{issue_id}/comments", status_code=201)
def add_comment(issue_id: int, data: s.CommentIn, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    issue = issue_access(db, issue_id, user)
    require_editor(db, issue.project_id, user)
    comment = m.Comment(issue_id=issue_id, author_id=user.id, body=data.body.strip())
    db.add(comment)
    record_activity(
        db,
        project_id=issue.project_id,
        actor=user,
        action="comment_added",
        summary="added a comment",
        issue=issue,
    )
    project = db.get(m.Project, issue.project_id)
    notify_users(
        db,
        issue_watchers(issue),
        actor=user,
        project_id=issue.project_id,
        issue=issue,
        notification_type="comment_added",
        message=f"{user.name} commented on {issue.title} in {project.name}",
    )
    db.commit()
    db.refresh(comment)
    return {
        "id": comment.id,
        "body": comment.body,
        "author": user.name,
        "author_id": user.id,
        "created_at": comment.created_at,
    }


@app.post("/api/issues/{issue_id}/attachments", status_code=201)
async def upload_attachment(
    issue_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: m.User = Depends(current_user),
):
    issue = issue_access(db, issue_id, user)
    require_editor(db, issue.project_id, user)
    allowed = {"image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"}
    if file.content_type not in allowed:
        raise HTTPException(415, "Only PNG, JPG, GIF, WEBP, and PDF files are allowed")
    data = await file.read()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "File size must be 5 MB or less")
    ext = Path(file.filename or "upload").suffix[:12]
    stored = f"{uuid.uuid4().hex}{ext}"
    with open(os.path.join(settings.UPLOAD_DIR, stored), "wb") as output:
        output.write(data)
    row = m.Attachment(
        issue_id=issue_id,
        uploaded_by=user.id,
        filename=file.filename or stored,
        stored_name=stored,
    )
    db.add(row)
    record_activity(
        db,
        project_id=issue.project_id,
        actor=user,
        action="attachment_added",
        summary=f"uploaded attachment {row.filename}",
        issue=issue,
    )
    notify_users(
        db,
        issue_watchers(issue),
        actor=user,
        project_id=issue.project_id,
        issue=issue,
        notification_type="attachment_added",
        message=f"{user.name} added an attachment to {issue.title}",
    )
    db.commit()
    db.refresh(row)
    return {"id": row.id, "filename": row.filename, "url": f"/uploads/{stored}"}


@app.get("/api/issues/{issue_id}/attachments")
def attachments(issue_id: int, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    issue_access(db, issue_id, user)
    rows = db.query(m.Attachment).filter_by(issue_id=issue_id).order_by(m.Attachment.created_at.desc()).all()
    return [{"id": row.id, "filename": row.filename, "url": f"/uploads/{row.stored_name}"} for row in rows]


# Activity history
@app.get("/api/issues/{issue_id}/activity")
def issue_activity(issue_id: int, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    issue = issue_access(db, issue_id, user)
    rows = (
        db.query(m.ActivityLog)
        .filter(m.ActivityLog.issue_id == issue_id)
        .order_by(m.ActivityLog.created_at.desc(), m.ActivityLog.id.desc())
        .limit(100)
        .all()
    )
    return [activity_dict(row) for row in rows]


@app.get("/api/projects/{project_id}/activity")
def project_activity(
    project_id: int,
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    user: m.User = Depends(current_user),
):
    require_project(db, project_id, user)
    rows = (
        db.query(m.ActivityLog)
        .filter(m.ActivityLog.project_id == project_id)
        .order_by(m.ActivityLog.created_at.desc(), m.ActivityLog.id.desc())
        .limit(limit)
        .all()
    )
    return [activity_dict(row) for row in rows]


# In-app notifications. Every endpoint is scoped to the authenticated user.
@app.get("/api/notifications")
def list_notifications(
    unread_only: bool = False,
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
    user: m.User = Depends(current_user),
):
    query = db.query(m.Notification).filter(m.Notification.user_id == user.id)
    if unread_only:
        query = query.filter(m.Notification.is_read.is_(False))
    rows = query.order_by(m.Notification.created_at.desc(), m.Notification.id.desc()).limit(limit).all()
    project_ids = {row.project_id for row in rows}
    projects = {
        project.id: project.name
        for project in db.query(m.Project).filter(m.Project.id.in_(project_ids)).all()
    } if project_ids else {}
    return [
        {
            "id": row.id,
            "project_id": row.project_id,
            "project_name": projects.get(row.project_id, "Project"),
            "issue_id": row.issue_id,
            "issue_title": row.issue_title,
            "type": row.notification_type,
            "message": row.message,
            "is_read": row.is_read,
            "created_at": row.created_at,
        }
        for row in rows
    ]


@app.patch("/api/notifications/{notification_id}/read")
def mark_notification_read(notification_id: int, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    notification = db.query(m.Notification).filter_by(id=notification_id, user_id=user.id).first()
    if not notification:
        raise HTTPException(404, "Notification not found")
    notification.is_read = True
    db.commit()
    return {"success": True}


@app.post("/api/notifications/read-all")
def mark_all_notifications_read(db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    db.query(m.Notification).filter_by(user_id=user.id, is_read=False).update({m.Notification.is_read: True})
    db.commit()
    return {"success": True}


# Analytics
@app.get("/api/analytics/overview")
def analytics_overview(db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    memberships = db.query(m.ProjectMember).filter_by(user_id=user.id).all()
    project_ids = [row.project_id for row in memberships]
    projects = db.query(m.Project).filter(m.Project.id.in_(project_ids)).order_by(m.Project.name.asc()).all() if project_ids else []
    issues = db.query(m.Issue).filter(m.Issue.project_id.in_(project_ids)).all() if project_ids else []
    status_counts = {status: 0 for status in STATUSES}
    priority_counts = {priority: 0 for priority in PRIORITIES}
    for issue in issues:
        status_counts[issue.status] = status_counts.get(issue.status, 0) + 1
        priority_counts[issue.priority] = priority_counts.get(issue.priority, 0) + 1
    project_summaries = []
    for project in projects:
        project_issues = [issue for issue in issues if issue.project_id == project.id]
        completed = sum(1 for issue in project_issues if issue.status == "done")
        project_summaries.append(
            {
                "id": project.id,
                "name": project.name,
                "key": project.key,
                "total_issues": len(project_issues),
                "completed_issues": completed,
                "completion_rate": round(completed / len(project_issues) * 100) if project_issues else 0,
            }
        )
    return {
        "total_projects": len(projects),
        "total_issues": len(issues),
        "completed_issues": status_counts["done"],
        "in_progress_issues": status_counts["in_progress"],
        "status_counts": status_counts,
        "priority_counts": priority_counts,
        "project_summaries": project_summaries,
    }


@app.get("/api/projects/{project_id}/analytics")
def project_analytics(project_id: int, db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    require_project(db, project_id, user)
    issues = db.query(m.Issue).filter_by(project_id=project_id).all()
    status_counts = {status: 0 for status in STATUSES}
    priority_counts = {priority: 0 for priority in PRIORITIES}
    for issue in issues:
        status_counts[issue.status] = status_counts.get(issue.status, 0) + 1
        priority_counts[issue.priority] = priority_counts.get(issue.priority, 0) + 1
    return {
        "total_issues": len(issues),
        "completed_issues": status_counts["done"],
        "completion_rate": round(status_counts["done"] / len(issues) * 100) if issues else 0,
        "status_counts": status_counts,
        "priority_counts": priority_counts,
    }
