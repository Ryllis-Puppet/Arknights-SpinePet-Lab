import type { InteractionBounds, Point } from "./desktop-interaction.js";
import {
  DEFAULT_USER_SCALE,
  requireUserScale,
  type UserScale,
} from "./scale-model.js";

export interface ScaleChangeRequest {
  userScale: unknown;
}

export interface ScaleStateSnapshot {
  committedUserScale: UserScale;
}

export type ScaleDecision = {
  accepted: true;
  previousUserScale: UserScale;
  committedUserScale: UserScale;
} | {
  accepted: false;
  previousUserScale: UserScale;
  committedUserScale: UserScale;
  reason: "special-active" | "scale-active";
};

export interface ScaleChangeAccepted extends Extract<ScaleDecision, { accepted: true }> {
  transactionId: number;
  previousContentBounds: InteractionBounds;
  contentBounds: InteractionBounds;
  desktopAnchor: Point;
}

export type ScaleChangeResult = ScaleChangeAccepted | Exclude<ScaleDecision, { accepted: true }>;

export class CommittedUserScale {
  #current: UserScale;

  constructor(initialScale: UserScale = DEFAULT_USER_SCALE) {
    this.#current = requireUserScale(initialScale);
  }

  get current(): UserScale {
    return this.#current;
  }

  snapshot(): ScaleStateSnapshot {
    return { committedUserScale: this.#current };
  }

  request(request: ScaleChangeRequest, allowed: boolean): ScaleDecision {
    const requestedScale = requireUserScale(request.userScale);
    const previousUserScale = this.#current;
    if (!allowed) {
      return {
        accepted: false,
        previousUserScale,
        committedUserScale: this.#current,
        reason: "special-active",
      };
    }
    this.#current = requestedScale;
    return {
      accepted: true,
      previousUserScale,
      committedUserScale: this.#current,
    };
  }
}
