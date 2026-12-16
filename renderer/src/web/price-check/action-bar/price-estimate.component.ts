import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TPipe } from '../../i18n/i18n';
import { PriceCheckState } from '../price-check.state';
import { PriceService } from '../trade/price.service';

import { estimatePrice } from '../trade/estimate';

@Component({
  selector: 'app-price-estimate',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './price-estimate.component.html',
  styleUrl: './price-estimate.component.scss',
})
export class PriceEstimateComponent {
  private state = inject(PriceCheckState);
  protected svc = inject(PriceService);

  // Computed only from listings the site already returned; no item data goes to third parties.
  private readonly eligible = computed(() => {
    const p = this.state.plan();
    return !!p && p.mode === 'search' && (p.rarity === 'Rare' || p.rarity === 'Magic') && !p.unique;
  });
  // The box shows "loading" while the first search runs, so the window does not grow when the price arrives.
  protected readonly loading = computed(() => this.eligible() && this.svc.busy() && !this.svc.listings().length);

  protected readonly estimate = computed(() => {
    if (!this.eligible()) return null;
    return estimatePrice(this.svc.listings(), this.svc.total());
  });
}
