import { Component, Input } from '@angular/core';
import type { UserStatus } from '@shared';

const STATUS: Record<UserStatus, string> = {
  active: 'bg-emerald-100 text-emerald-800',
  idle: 'bg-amber-100 text-amber-800',
  paused: 'bg-slate-200 text-slate-700',
  offline: 'bg-slate-100 text-slate-500',
};

@Component({
  selector: 'app-status-badge',
  standalone: true,
  template: `<span class="badge" [class]="'badge ' + cls">
    <span class="h-1.5 w-1.5 rounded-full" [class]="status === 'active' ? 'h-1.5 w-1.5 rounded-full bg-emerald-500' : 'h-1.5 w-1.5 rounded-full bg-current'"></span>
    {{ status }}
  </span>`,
})
export class StatusBadgeComponent {
  @Input({ required: true }) status: UserStatus = 'offline';
  get cls(): string {
    return STATUS[this.status];
  }
}

@Component({
  selector: 'app-stat',
  standalone: true,
  template: `<div class="card">
    <p class="text-sm text-slate-500">{{ label }}</p>
    <p class="mt-1 text-2xl font-semibold">{{ value }}</p>
    @if (hint) {
      <p class="mt-1 text-xs text-slate-500">{{ hint }}</p>
    }
  </div>`,
})
export class StatComponent {
  @Input({ required: true }) label = '';
  @Input({ required: true }) value = '';
  @Input() hint = '';
}

@Component({
  selector: 'app-error-note',
  standalone: true,
  template: `@if (error) {
    <div class="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
      @if (indexUrl) {
        <p class="font-medium">This page needs a Firestore index that isn't ready yet.</p>
        <p class="mt-1">
          Deploy all indexes from the project folder with <code class="rounded bg-rose-100 px-1">npm run deploy:rules</code>, or create just this one.
          New indexes take a few minutes to build; then refresh.
        </p>
        <a [href]="indexUrl" target="_blank" rel="noopener noreferrer" class="btn-secondary mt-2 border-rose-200 py-1.5 text-rose-700">Create index in Firebase console</a>
      } @else {
        {{ error }}
      }
    </div>
  }`,
})
export class ErrorNoteComponent {
  @Input() error: string | null = null;

  /** The "create index" link Firestore puts in its error message, if any. */
  get indexUrl(): string | null {
    return this.error?.match(/https:\/\/console\.firebase\.google\.com\S+/)?.[0] ?? null;
  }
}
