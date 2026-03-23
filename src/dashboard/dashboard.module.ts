import { Module } from '@nestjs/common';

import { EndpointsApiService } from './api.controller';
import { DashboardAuthGuard } from './dashboard-auth.guard';
import { DashboardPageService } from './dashboard.controller';
import { DashboardRegistrarService } from './dashboard-registrar.service';

@Module({
  providers: [
    DashboardPageService,
    EndpointsApiService,
    DashboardAuthGuard,
    DashboardRegistrarService
  ],
  exports: [
    DashboardPageService,
    EndpointsApiService,
    DashboardAuthGuard,
    DashboardRegistrarService
  ]
})
export class DashboardModule {}
