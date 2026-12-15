import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { LogsService } from './logs.service.js';
import { listLogsQuerySchema, type ListLogsQueryDto } from './dto/logs.dto.js';

const idPipe = new ZodValidationPipe(z.string().min(1).max(64));

@ApiTags('system/logs')
@ApiBearerAuth()
@Controller('system/logs')
export class LogsController {
  constructor(private readonly logsService: LogsService) {}

  @Get()
  @RequirePerms('system:log:read')
  @ApiOperation({ summary: '审计日志列表（分页 + 多条件过滤）' })
  @ApiQuery({ name: 'page', required: false, schema: { type: 'integer', minimum: 1 } })
  @ApiQuery({ name: 'size', required: false, schema: { type: 'integer', minimum: 1, maximum: 100 } })
  @ApiQuery({ name: 'module', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'action', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'actorId', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'targetType', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'targetId', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'success', required: false, schema: { type: 'boolean' } })
  @ApiQuery({ name: 'from', required: false, schema: { type: 'string', format: 'date-time' } })
  @ApiQuery({ name: 'to', required: false, schema: { type: 'string', format: 'date-time' } })
  list(@Query(new ZodValidationPipe(listLogsQuerySchema)) query: ListLogsQueryDto) {
    return this.logsService.list(query);
  }

  @Get(':id')
  @RequirePerms('system:log:read')
  @ApiOperation({ summary: '审计日志详情（含脱敏前后快照）' })
  detail(@Param('id', idPipe) id: string) {
    return this.logsService.detail(id);
  }
}