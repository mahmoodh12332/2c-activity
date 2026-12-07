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
    <p class="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
      @if (error.includes('index')) {
        A Firestore index is still building or missing. Deploy firestore.indexes.json and wait a few minutes.
      }
      {{ error }}
    </p>
  }`,
})
export class ErrorNoteComponent {
  @Input() error: string | null = null;
}
