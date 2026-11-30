from pydantic import BaseModel, EmailStr, Field
from typing import Optional

class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8)
class LoginIn(BaseModel):
    email: EmailStr
    password: str
class UserOut(BaseModel):
    id: int
    name: str
    email: EmailStr
    class Config: from_attributes = True
class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
class ProjectIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    key: str = Field(min_length=2, max_length=12)
    description: str = ""
class MemberIn(BaseModel):
    email: EmailStr
    role: str = "developer"
class IssueIn(BaseModel):
    title: str = Field(min_length=3, max_length=220)
    description: str = ""
    issue_type: str = "bug"
    priority: str = "medium"
    status: str = "todo"
    assignee_id: Optional[int] = None
class IssuePatch(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    issue_type: Optional[str] = None
    priority: Optional[str] = None
    status: Optional[str] = None
    assignee_id: Optional[int] = None
class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
