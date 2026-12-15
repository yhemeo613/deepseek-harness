import { Body, Controller, Get, HttpCode, Post, Req, HttpStatus } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { zodToOpenApi } from '../common/utils/zod-openapi.util.js';
import { AuthService } from './auth.service.js';
import type { AuthUser } from './auth.types.js';
import {
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
  type LoginDto,
  type LogoutDto,
  type RefreshDto,
  type RegisterDto,
} from './dto/auth.dto.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('me/profile')
  @ApiBearerAuth()
  @ApiOperation({ summary: '当前用户画像（角色码与权限码）' })
  profile(@CurrentUser() user: AuthUser) {
    return this.authService.profile(user.id);
  }

  @Get('me/menus')
  @ApiBearerAuth()
  @ApiOperation({ summary: '当前用户可见菜单树（目录 + 页面）' })
  menus(@CurrentUser() user: AuthUser) {
    return this.authService.menus(user.id);
  }

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: '注册（返回用户与双令牌）' })
  @ApiBody({ schema: zodToOpenApi(registerSchema) })
  async register(@Body(new ZodValidationPipe(registerSchema)) dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Post('login')
  @ApiOperation({ summary: '登录（返回用户与双令牌）' })
  @ApiBody({ schema: zodToOpenApi(loginSchema) })
  async login(@Body(new ZodValidationPipe(loginSchema)) dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Public()
  @Post('refresh')
  @ApiOperation({ summary: '刷新令牌（旧 refresh 一次性作废）' })
  @ApiBody({ schema: zodToOpenApi(refreshSchema) })
  async refresh(@Body(new ZodValidationPipe(refreshSchema)) dto: RefreshDto) {
    return this.authService.refresh(dto);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '登出（拉黑当前 access，吊销 refresh）' })
  async logout(
    @Req() request: { headers: Record<string, string | undefined> },
    @Body(new ZodValidationPipe(logoutSchema)) dto: LogoutDto,
  ): Promise<void> {
    const authorization = request.headers['authorization'] ?? null;
    const accessToken = authorization?.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length)
      : null;
    await this.authService.logout(accessToken, dto);
  }
}
