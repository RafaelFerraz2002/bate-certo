import { Module } from '@nestjs/common';
import { SaudeController } from './saude.controller.ts';

@Module({ controllers: [SaudeController] })
export class SaudeModule {}
