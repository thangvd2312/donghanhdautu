import { Module } from '@nestjs/common';
import { LlmService } from '../alerts/llm.service';
import { MacroModule } from '../macro/macro.module';
import { MarketModule } from '../market/market.module';
import { NewsModule } from '../news/news.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { AdvisorConversationsService } from './advisor-conversations.service';
import { AdvisorController } from './advisor.controller';
import { AdvisorService } from './advisor.service';
import { PageReaderService } from './page-reader.service';
import { ScopeGuardService } from './scope.service';
import { AdvisorToolData } from './tool-data';
import { AdvisorTools } from './tools';
import { VerifierService } from './verifier.service';
import { MinimaxSearchProvider } from './web-search/minimax-search.provider';
import { TavilySearchProvider } from './web-search/tavily-search.provider';
import { WEB_SEARCH_PROVIDERS } from './web-search/web-search.provider';
import type { WebSearchProvider } from './web-search/web-search.provider';
import { WebSearchService } from './web-search/web-search.service';

@Module({
  imports: [MarketModule, PortfolioModule, NewsModule, MacroModule],
  controllers: [AdvisorController],
  providers: [
    AdvisorService,
    AdvisorConversationsService,
    AdvisorTools,
    AdvisorToolData,
    PageReaderService,
    TavilySearchProvider,
    MinimaxSearchProvider,
    {
      provide: WEB_SEARCH_PROVIDERS,
      // Thứ tự ưu tiên khi không đặt WEB_SEARCH_PROVIDER: Tavily trước, sau đó MiniMax
      useFactory: (tavily: TavilySearchProvider, minimax: MinimaxSearchProvider): WebSearchProvider[] => [
        tavily,
        minimax,
      ],
      inject: [TavilySearchProvider, MinimaxSearchProvider],
    },
    WebSearchService,
    VerifierService,
    ScopeGuardService,
    LlmService,
  ],
  exports: [AdvisorService, AdvisorToolData, VerifierService],
})
export class AdvisorModule {}
