from datetime import datetime
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator
from .categories import CATEGORIES
from .config import TZ


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=6, max_length=100)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class AdminUserIn(RegisterIn):
    role: str = Field(pattern="^(student|faculty|admin)$")


class RoleIn(BaseModel):
    role: str = Field(pattern="^(student|faculty|admin)$")


class ProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class ResourceIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    category: str
    location: str = Field(default="", max_length=150)
    capacity: int = Field(default=0, ge=0)
    description: str = Field(default="", max_length=10000)
    requires_approval: bool = False
    max_duration_minutes: int = Field(default=120, ge=15)
    student_advance_days: int = Field(default=7, ge=1)
    faculty_advance_days: int = Field(default=30, ge=1)
    open_hour: int = Field(default=8, ge=0, le=23)
    close_hour: int = Field(default=20, ge=1, le=24)
    checkin_grace_minutes: int = Field(default=15, ge=0)
    is_active: bool = True

    @field_validator("category")
    @classmethod
    def valid_category(cls, value: str) -> str:
        if value not in CATEGORIES:
            raise ValueError("Unknown resource category.")
        return value

    @model_validator(mode="after")
    def validate_hours_and_approval(self):
        if self.close_hour <= self.open_hour:
            raise ValueError("Closing hour must be later than opening hour.")
        if CATEGORIES[self.category]["requires_approval"]:
            self.requires_approval = True
        return self


class BookingIn(BaseModel):
    resource_id: int = Field(gt=0)
    start_time: datetime
    end_time: datetime
    purpose: str = Field(default="", max_length=300)
    is_academic: bool = False

    @field_validator("start_time", "end_time")
    @classmethod
    def localize_naive_time(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=TZ) if value.tzinfo is None else value


class BookingChange(BaseModel):
    start_time: datetime
    end_time: datetime

    @field_validator("start_time", "end_time")
    @classmethod
    def localize_naive_time(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=TZ) if value.tzinfo is None else value


class RejectIn(BaseModel):
    reason: str = Field(default="", max_length=500)