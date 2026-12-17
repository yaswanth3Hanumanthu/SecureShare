import { cn } from '@/lib/utils';

export function BrandMark({ size = 'md', className }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const boxSize =
    size === 'lg' ? 'h-14 w-14 rounded-2xl p-3' : size === 'sm' ? 'h-7 w-7 rounded-lg p-1.5' : 'h-9 w-9 rounded-xl p-2';
  const dotSize = size === 'lg' ? 'h-3 w-3' : size === 'sm' ? 'h-1.5 w-1.5' : 'h-2 w-2';

  return (
    <div
      className={cn(
        'inline-flex items-center justify-center bg-white border border-slate-200/90 shadow-[0_8px_24px_rgba(15,23,42,0.08)]',
        boxSize,
        className,
      )}
    >
      <div className="grid grid-cols-2 gap-1">
        <span className={cn('rounded-full bg-[#1D6BFF]', dotSize)} />
        <span className={cn('rounded-full bg-slate-900', dotSize)} />
        <span className={cn('rounded-full bg-slate-900', dotSize)} />
        <span className={cn('rounded-full bg-slate-900', dotSize)} />
      </div>
    </div>
  );
}

export function BrandLogo({ showText = true }: { showText?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5">
      <BrandMark size="sm" />
      {showText && (
        <span className="font-display text-lg font-bold tracking-tight text-slate-900">
          SecureShare
        </span>
      )}
    </div>
  );
}
