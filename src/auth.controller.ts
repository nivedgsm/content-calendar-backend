import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthBotIdGuard } from './auth-bot-id.guard';
import { LoginDto, LogoutDto, RefreshTokenDto, RegisterDto, SwitchCompanyDto } from './auth.dto';
import { AuthUser, CurrentUser, JwtGuard } from './auth';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @UseGuards(AuthBotIdGuard)
  login(@Body() body: LoginDto) {
    return this.auth.login(body.email, body.password);
  }

  @Post('register')
  @UseGuards(AuthBotIdGuard)
  register(@Body() body: RegisterDto) {
    return this.auth.register(body.name, body.email, body.password, body.agencyName);
  }

  @Post('refresh')
  refresh(@Body() body: RefreshTokenDto) {
    return this.auth.refresh(body.refreshToken);
  }

  @Post('logout')
  logout(@Body() body: LogoutDto = {}) {
    return this.auth.logout(body.refreshToken);
  }

  @Get('companies')
  @UseGuards(JwtGuard)
  companies(@CurrentUser() user: AuthUser) {
    return this.auth.companies(user.id);
  }

  @Post('switch-company')
  @UseGuards(JwtGuard)
  switchCompany(@CurrentUser() user: AuthUser, @Body() body: SwitchCompanyDto) {
    return this.auth.switchCompany(user.id, body.refreshToken, body.agencyId);
  }
}
