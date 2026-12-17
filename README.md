# SecureShare — Multi-Level Secure and Controlled File Sharing System

A TypeScript full-stack web application implementing configurable progressive security levels for controlled file sharing, designed with loosely coupled cloud storage adapters (Local, AWS S3, Google Cloud Storage).

## Architecture Overview

- **Frontend (`client/`)**: React + Vite + TypeScript + Tailwind CSS + reusable UI components
- **Backend (`server/`)**: Node.js + Express + TypeScript + Mongoose + Zod + Argon2id + JWT
- **Database**: MongoDB (Docker Compose for local dev, MongoDB Atlas for cloud)
- **Storage Adapters (`server/src/providers/storage/`)**:
  - `LocalStorageProvider` (`STORAGE_PROVIDER=local`)
  - `S3StorageProvider` (`STORAGE_PROVIDER=s3`)
  - `GCSStorageProvider` (`STORAGE_PROVIDER=gcs`)

## Current Implementation Status (Milestone 1)

- Project scaffolding (`client/`, `server/`, `docker-compose.yml`, `server/Dockerfile`)
- MongoDB Mongoose models (`User`, `File`, `Share`, `AccessLog`)
- Loosely coupled `StorageProvider` abstraction (`local`, `s3`, `gcs`)
- JWT Authentication (`/api/auth/register`, `/login`, `/me`, `/change-password`) with Argon2id
- Live Database Dashboard API (`/api/dashboard/overview`, `/api/dashboard/logs`)
- ChronoTask-inspired light dot-matrix UI (Landing, Login, Register, Dashboard, Settings)

*(Milestones 2 & 3 will implement Level 1 Basic Sharing and Level 2 Protected Sharing.)*

## Local Setup

1. Copy `.env.example` to `server/.env` and customize secrets as needed.
2. Start MongoDB using Docker:
   ```powershell
   docker compose up -d mongo
   ```
3. Run backend & frontend in separate terminals:
   ```powershell
   npm run dev:server
   npm run dev:client
   ```
4. Run automated backend tests (uses `mongodb-memory-server`):
   ```powershell
   npm run test:server
   ```

## Cloud Deployment Notes (AWS or GCP)

The backend container (`server/Dockerfile`) is cloud-agnostic:
- Set `STORAGE_PROVIDER=s3`, `AWS_REGION`, `AWS_S3_BUCKET`, and IAM/keys for **AWS S3**.
- Set `STORAGE_PROVIDER=gcs`, `GCP_PROJECT_ID`, and `GCP_GCS_BUCKET` for **Google Cloud Storage**.
- Set `MONGODB_URI` to your **MongoDB Atlas** cluster hosted in the same cloud region.
- Deploy `client/` (`npm --prefix client run build`) to **Firebase Hosting / Cloud CDN** (GCP) or **Amplify / S3 + CloudFront** (AWS) with `VITE_API_BASE_URL` pointing to your backend API URL.
