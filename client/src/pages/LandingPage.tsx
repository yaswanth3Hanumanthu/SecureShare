import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Cloud,
  Database,
  FileCheck2,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { BrandLogo, BrandMark } from '@/components/BrandLogo';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';

const securityLevels = [
  {
    level: 'Level 1',
    name: 'Basic Sharing',
    status: 'Active',
    desc: 'Upload files, generate cryptographically random links, and revoke access anytime.',
    icon: Shield,
    tone: 'emerald' as const,
  },
  {
    level: 'Level 2',
    name: 'Protected Sharing',
    status: 'Active',
    desc: 'Argon2id password-protected links, rate-limited checks, and optional recipient auth.',
    icon: KeyRound,
    tone: 'emerald' as const,
  },
  {
    level: 'Level 3',
    name: 'Encrypted Sharing',
    status: 'Active',
    desc: 'Streaming AES-256-GCM encryption at rest with envelope keys and SHA-256 integrity.',
    icon: Lock,
    tone: 'emerald' as const,
  },
  {
    level: 'Level 4',
    name: 'Time-Controlled',
    status: 'Active',
    desc: 'Per-request expiry checks, atomic download limits, and one-time download support.',
    icon: Timer,
    tone: 'emerald' as const,
  },
  {
    level: 'Level 5',
    name: 'Advanced Restricted',
    status: 'Active',
    desc: 'Unified enforcement combining AES-256-GCM, passwords, recipient auth, expiry, limits, and full audit logs.',
    icon: ShieldCheck,
    tone: 'navy' as const,
  },
];

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-dot-matrix text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-8">
          <Link to="/" className="focus:outline-none">
            <BrandLogo />
          </Link>

          <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="transition hover:text-slate-900">
              Features
            </a>
            <a href="#levels" className="transition hover:text-slate-900">
              Security Levels
            </a>
            <a href="#architecture" className="transition hover:text-slate-900">
              Architecture
            </a>
          </nav>

          <div className="flex items-center gap-3">
            {user ? (
              <Link to="/dashboard">
                <Button size="sm">
                  Open Dashboard
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:text-slate-900"
                >
                  Sign in
                </Link>
                <Link to="/register">
                  <Button variant="outline" size="sm" className="rounded-xl px-4">
                    Get started
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section with ChronoTask-inspired Floating Cards over Black Dot-Matrix */}
      <section className="relative overflow-hidden py-20 sm:py-28">
        <div className="relative mx-auto max-w-7xl px-4 sm:px-8">
          {/* Top-Left Floating Sticky Note + Badge (Desktop) */}
          <div className="pointer-events-none absolute -top-4 left-4 hidden xl:block">
            <div className="relative w-56 -rotate-6 rounded-xl border border-amber-200/90 bg-[#FFF3A8] p-4 shadow-[0_18px_36px_rgba(15,23,42,0.09)]">
              <div className="mx-auto mb-2 h-2.5 w-2.5 rounded-full bg-red-500 shadow-xs" />
              <p className="text-xs font-medium leading-relaxed text-slate-800">
                Enforce progressive security policies on the backend—never rely on client checks.
              </p>
            </div>
            <div className="ml-16 -mt-4 inline-flex h-13 w-13 rotate-3 items-center justify-center rounded-2xl border border-slate-200/90 bg-white shadow-[0_14px_28px_rgba(15,23,42,0.1)]">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1D6BFF] text-white">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </div>
          </div>

          {/* Top-Right Floating Access Window Card (Desktop) */}
          <div className="pointer-events-none absolute -top-2 right-6 hidden xl:block">
            <div className="flex items-start gap-3">
              <div className="mt-10 flex h-12 w-12 -rotate-6 items-center justify-center rounded-2xl border border-slate-200/90 bg-white shadow-[0_14px_28px_rgba(15,23,42,0.1)]">
                <Clock className="h-6 w-6 text-slate-800" />
              </div>
              <div className="w-60 rotate-6 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_18px_36px_rgba(15,23,42,0.08)]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Access Policy</span>
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#1D6BFF]">
                    Enforced
                  </span>
                </div>
                <div className="mt-3 rounded-xl bg-slate-50 p-2.5">
                  <p className="text-xs font-semibold text-slate-800">Protected Link Check</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Argon2id + Rate Limited</p>
                  <div className="mt-2 inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                    <ShieldCheck className="h-3 w-3" />
                    SHA-256 Verified
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Center Hero Content */}
          <div className="mx-auto max-w-2xl text-center">
            <div className="mb-7 flex justify-center">
              <BrandMark size="lg" />
            </div>

            <h1 className="font-display text-4xl font-extrabold tracking-tight text-slate-900 sm:text-6xl sm:leading-[1.1]">
              Share, protect, and control{' '}
              <span className="block font-bold text-slate-500/85">all in one place</span>
            </h1>

            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              A multi-level secure file sharing platform balancing cryptographic protection,
              access control, and transfer performance across five configurable security levels.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link to={user ? '/dashboard' : '/register'}>
                <Button size="lg" className="px-7 text-sm font-semibold">
                  {user ? 'Go to Dashboard' : 'Start Sharing Securely'}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <a href="#levels">
                <Button variant="outline" size="lg" className="px-6 text-sm">
                  Explore 5 Security Levels
                </Button>
              </a>
            </div>
          </div>

          {/* Bottom-Left & Bottom-Right Floating Cards */}
          <div className="mt-14 grid gap-6 md:grid-cols-2 xl:mt-16">
            <Card className="mx-auto w-full max-w-md p-5 xl:mx-0 xl:-rotate-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Progressive Security Profiles
                </span>
                <Badge tone="blue">Single Policy Engine</Badge>
              </div>
              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-800">Level 1 · Basic Link Sharing</span>
                    <span className="text-emerald-600">100%</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full w-full rounded-full bg-[#1D6BFF]" />
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-800">Level 2 · Password & Recipient Auth</span>
                    <span className="text-emerald-600">100%</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full w-full rounded-full bg-emerald-500" />
                  </div>
                </div>
              </div>
            </Card>

            <Card className="mx-auto w-full max-w-md p-5 xl:ml-auto xl:rotate-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Cloud-Agnostic Storage Adapters
                </span>
                <Badge tone="neutral">Loosely Coupled</Badge>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Switch between local disk, AWS S3, or Google Cloud Storage via environment config.
              </p>
              <div className="mt-4 grid grid-cols-3 gap-3">
                {[
                  { label: 'AWS S3', icon: Cloud, accent: 'text-amber-600 bg-amber-50' },
                  { label: 'Google Cloud', icon: Database, accent: 'text-blue-600 bg-blue-50' },
                  { label: 'MongoDB Atlas', icon: FileCheck2, accent: 'text-emerald-600 bg-emerald-50' },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-3.5 text-center shadow-xs"
                    >
                      <div
                        className={`flex h-10 w-10 items-center justify-center rounded-xl ${item.accent}`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="mt-2 text-[11px] font-semibold text-slate-700">
                        {item.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* 5 Security Levels Section */}
      <section id="levels" className="border-t border-slate-200/70 bg-white/75 py-20 backdrop-blur-xs">
        <div className="mx-auto max-w-7xl px-4 sm:px-8">
          <div className="max-w-2xl">
            <Badge tone="blue">Configurable Protection</Badge>
            <h2 className="font-display mt-3 text-3xl font-bold tracking-tight text-slate-900">
              Five progressive security levels
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Every download request passes through one centralized backend Policy Engine that
              enforces the exact protection profile selected by the sender.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {securityLevels.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.level} className="p-6 transition hover:-translate-y-0.5">
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
                      <Icon className="h-5 w-5" />
                    </div>
                    <Badge tone={item.tone}>{item.status}</Badge>
                  </div>
                  <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-[#1D6BFF]">
                    {item.level}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold text-slate-900">
                    {item.name}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.desc}</p>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Architecture & Features Footer */}
      <section id="architecture" className="py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-8">
          <Card id="features" className="p-8 sm:p-10">
            <div className="grid gap-8 md:grid-cols-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Zero Hardcoded Secrets
                </h3>
                <p className="mt-2 text-sm text-slate-600">
                  Tokens are hashed with SHA-256, passwords use Argon2id, and storage paths stay
                  strictly internal.
                </p>
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Streaming Architecture
                </h3>
                <p className="mt-2 text-sm text-slate-600">
                  Built to stream files up to 500 MB across Local, AWS S3, and GCP Cloud Storage
                  adapters without RAM bloat.
                </p>
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Research Benchmark Ready
                </h3>
                <p className="mt-2 text-sm text-slate-600">
                  Designed to evaluate security vs. transfer performance across 1 MB to 500 MB
                  workloads.
                </p>
              </div>
            </div>
          </Card>
        </div>
      </section>
    </div>
  );
}
