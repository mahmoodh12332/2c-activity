import { AfterViewInit, Component, ElementRef, Input, OnChanges, OnDestroy, ViewChild } from '@angular/core';
import { Chart, registerables, type ChartDataset } from 'chart.js';

Chart.register(...registerables);

export interface BarSeries {
  label: string;
  data: number[];
  color: string;
  /** Series with the same stack name are stacked on top of each other. */
  stack?: string;
}

/** Thin wrapper around Chart.js for the bar charts used in the panel. */
@Component({
  selector: 'app-bar-chart',
  standalone: true,
  template: `<div [style.height.px]="height" class="relative"><canvas #canvas></canvas></div>`,
})
export class BarChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input({ required: true }) labels: string[] = [];
  @Input({ required: true }) series: BarSeries[] = [];
  @Input() height = 240;
  @Input() horizontal = false;
  @Input() unit = 'h';

  @ViewChild('canvas') private canvas!: ElementRef<HTMLCanvasElement>;
  private chart: Chart<'bar'> | null = null;

  ngAfterViewInit(): void {
    this.render();
  }

  ngOnChanges(): void {
    if (!this.chart) return;
    this.chart.data.labels = this.labels;
    this.chart.data.datasets = this.datasets();
    this.chart.update();
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
  }

  private datasets(): ChartDataset<'bar'>[] {
    return this.series.map((s) => ({
      label: s.label,
      data: s.data,
      backgroundColor: s.color,
      stack: s.stack ?? s.label,
      borderRadius: 3,
      maxBarThickness: 36,
    }));
  }

  private render(): void {
    const stacked = this.series.some((s) => s.stack);
    const unit = this.unit;
    this.chart = new Chart<'bar'>(this.canvas.nativeElement, {
      type: 'bar',
      data: { labels: this.labels, datasets: this.datasets() },
      options: {
        indexAxis: this.horizontal ? 'y' : 'x',
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: { display: this.series.length > 1, position: 'bottom', labels: { boxWidth: 12, font: { size: 12 } } },
          tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.formattedValue} ${unit}` } },
        },
        scales: {
          x: { stacked, grid: { display: this.horizontal, color: '#e2e8f0' }, ticks: { font: { size: 11 } } },
          y: { stacked, grid: { display: !this.horizontal, color: '#e2e8f0' }, ticks: { font: { size: 11 } }, beginAtZero: true },
        },
      },
    });
  }
}
