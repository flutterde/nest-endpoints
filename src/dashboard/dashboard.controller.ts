import {
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  NotFoundException,
  Type,
  UseGuards
} from '@nestjs/common';

import { ENDPOINTS_CONFIG } from '../endpoints.constants';
import { ResolvedEndpointsConfig } from '../endpoints.config';
import { normalizePath } from '../utils/path-normalizer.util';
import { DashboardAuthGuard } from './dashboard-auth.guard';
import { EMBEDDED_DASHBOARD_BUNDLE } from './ui-bundle';

@Injectable()
export class DashboardPageService {
  constructor(
    @Inject(ENDPOINTS_CONFIG)
    private readonly config: ResolvedEndpointsConfig,
  ) {}

  renderHtml(basePath: string): string {
    const assetVersion = getPackageVersion() ?? 'dev';

    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>nest-endpoints</title>
    <link rel="stylesheet" href="${basePath}/static/dashboard.bundle.css?v=${assetVersion}" />
  </head>
  <body>
    <div id="root"></div>
    <script>
      window.__NEST_ENDPOINTS_CONFIG__ = ${JSON.stringify({
        basePath,
        ui: this.config.ui
      })};
    </script>
    <script src="${basePath}/static/dashboard.bundle.js?v=${assetVersion}"></script>
  </body>
</html>`;
  }

  getScript(): string {
    return EMBEDDED_DASHBOARD_BUNDLE.script;
  }

  getStyles(): string {
    return EMBEDDED_DASHBOARD_BUNDLE.style;
  }
}

export function createDashboardController(basePath: string): Type<unknown> {
  @Controller(basePath)
  @UseGuards(DashboardAuthGuard)
  class GeneratedDashboardController {
    constructor(
      private readonly dashboardPageService: DashboardPageService,
      @Inject(ENDPOINTS_CONFIG)
      private readonly config: ResolvedEndpointsConfig,
    ) {}

    @Get()
    @Header('Content-Type', 'text/html; charset=utf-8')
    renderIndex(): string {
      if (!this.config.ui.enabled) {
        throw new NotFoundException();
      }

      return this.dashboardPageService.renderHtml(normalizePath(basePath));
    }

    @Get('static/dashboard.bundle.js')
    @Header('Content-Type', 'application/javascript; charset=utf-8')
    renderScript(): string {
      if (!this.config.ui.enabled) {
        throw new NotFoundException();
      }

      return this.dashboardPageService.getScript();
    }

    @Get('static/dashboard.bundle.css')
    @Header('Content-Type', 'text/css; charset=utf-8')
    renderStyles(): string {
      if (!this.config.ui.enabled) {
        throw new NotFoundException();
      }

      return this.dashboardPageService.getStyles();
    }
  }

  return GeneratedDashboardController;
}

function getPackageVersion(): string | undefined {
  try {
    const packageJson = require('../../package.json') as { version?: string };
    return packageJson.version;
  } catch {
    return undefined;
  }
}
