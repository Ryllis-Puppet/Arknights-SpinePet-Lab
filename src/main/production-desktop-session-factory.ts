import { activateProductionDesktopSession } from "./desktop-production-activation.js";
import {
  DesktopSession,
  type DesktopSessionWindow,
  SingleDesktopSessionGuard,
} from "./desktop-session.js";
import type {
  SwitchReadiness,
  SwitchableDesktopSession,
} from "./desktop-switch.js";

export interface ProductionDesktopSessionHooks {
  beginSwitch(): Promise<SwitchReadiness>;
  cancelSwitch(): Promise<void>;
  savePosition(): Promise<void>;
}

export interface ProductionDesktopSessionPlan<TWindow extends DesktopSessionWindow> {
  readonly window: TWindow;
  installRequiredHandlers(): void;
  bootRenderer(): Promise<void>;
  complete(): Promise<ProductionDesktopSessionHooks>;
}

export interface ProductionDesktopSessionBuildContext<TPrepared> {
  readonly prepared: TPrepared;
  readonly session: DesktopSession;
}

export interface ProductionDesktopSessionFactoryOptions<
  TPrepared,
  TWindow extends DesktopSessionWindow,
> {
  readonly guard: SingleDesktopSessionGuard;
  readonly buildPlan: (
    context: ProductionDesktopSessionBuildContext<TPrepared>,
  ) => ProductionDesktopSessionPlan<TWindow> | Promise<ProductionDesktopSessionPlan<TWindow>>;
  readonly reportCleanupError?: (error: unknown) => void;
}

export class ProductionDesktopSessionRuntime<
  TPrepared,
  TWindow extends DesktopSessionWindow,
> implements SwitchableDesktopSession<TPrepared> {
  constructor(
    readonly prepared: TPrepared,
    readonly window: TWindow,
    private readonly session: DesktopSession,
    private readonly hooks: ProductionDesktopSessionHooks,
  ) {}

  beginSwitch(): Promise<SwitchReadiness> {
    return this.hooks.beginSwitch();
  }

  onClosed(listener: () => void): () => void {
    return this.session.onClosed(listener);
  }

  get closed(): boolean { return this.window.isDestroyed(); }

  cancelSwitch(): Promise<void> {
    return this.hooks.cancelSwitch();
  }

  savePosition(): Promise<void> {
    return this.hooks.savePosition();
  }

  stopListeners(): void {
    this.session.stopControllers();
  }

  dispose(): void {
    this.session.abort();
  }
}

export class ProductionDesktopSessionFactory<
  TPrepared,
  TWindow extends DesktopSessionWindow,
> {
  constructor(
    private readonly options: ProductionDesktopSessionFactoryOptions<TPrepared, TWindow>,
  ) {}

  async create(prepared: TPrepared): Promise<ProductionDesktopSessionRuntime<TPrepared, TWindow>> {
    const session = new DesktopSession(
      this.options.guard,
      this.options.reportCleanupError,
    );
    session.begin();
    try {
      const plan = await this.options.buildPlan({ prepared, session });
      await activateProductionDesktopSession({
        installRequiredHandlers: () => plan.installRequiredHandlers(),
        bootRenderer: () => plan.bootRenderer(),
      });
      const hooks = await plan.complete();
      return new ProductionDesktopSessionRuntime(
        prepared,
        plan.window,
        session,
        hooks,
      );
    } catch (error) {
      session.abort();
      throw error;
    }
  }
}
