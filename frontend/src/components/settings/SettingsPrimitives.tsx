import type { ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';

interface SettingsSectionProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** A titled block of settings with the shared heading and spacing rhythm. */
export function SettingsSection({
  title,
  description,
  action,
  children,
  className,
}: SettingsSectionProps) {
  const heading = (
    <div className="space-y-2">
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
        {title}
      </h3>
      {description ? <p className="text-[11.5px] text-muted-foreground">{description}</p> : null}
    </div>
  );
  return (
    <section className={twMerge('space-y-4', className)}>
      {action ? (
        <div className="flex items-start justify-between gap-3">
          {heading}
          <div className="shrink-0 pt-0.5">{action}</div>
        </div>
      ) : (
        heading
      )}
      {children}
    </section>
  );
}

interface SettingsCardProps {
  children: ReactNode;
  className?: string;
  /** Draw a hairline between direct row children. */
  divided?: boolean;
}

/** The single card surface shared by settings groups. */
export function SettingsCard({ children, className, divided = false }: SettingsCardProps) {
  return (
    <div
      className={twMerge(
        'rounded-xl border border-border bg-card',
        divided && 'divide-y divide-border/60',
        className
      )}
    >
      {children}
    </div>
  );
}

interface SettingsRowProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
  controlClassName?: string;
}

/** One labelled setting with an optional trailing control. */
export function SettingsRow({
  title,
  description,
  icon,
  children,
  className,
  controlClassName,
}: SettingsRowProps) {
  return (
    <div className={twMerge('flex items-center justify-between gap-4 p-4', className)}>
      <div className="flex min-w-0 gap-3">
        {icon ? <span className="mt-0.5 shrink-0 text-muted-foreground/80">{icon}</span> : null}
        <div className="min-w-0">
          <span className="block text-[13px] font-medium text-foreground">{title}</span>
          {description ? (
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {children != null ? (
        <div className={twMerge('flex shrink-0 items-center', controlClassName)}>{children}</div>
      ) : null}
    </div>
  );
}
