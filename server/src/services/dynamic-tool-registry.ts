/**
 * Enhanced Tool Registry with Dynamic Loading Support
 * 
 * This registry can work in two modes:
 * 1. Dynamic Mode: Loads tools from Python manifest (preferred)
 * 2. Fallback Mode: Returns minimal demo tools when Python is unavailable
 */

import { logger } from '../utils/logger.js';
import { PythonBridge } from './python-bridge.js';
import { DynamicToolRegistry } from '../tools/dynamic-registry.js';

export interface MCPTool {
  definition: {
    name: string;
    description: string;
    inputSchema: unknown;
  };
  handler: (args: unknown) => Promise<{
    content: Array<{ type: string; text: string }>;
  }>;
}

/**
 * Fallback tools for when Python listener is unavailable
 */
const FALLBACK_TOOLS: MCPTool[] = [
  {
    definition: {
      name: 'help',
      description: 'Get help and available tools information',
      inputSchema: {
        type: 'object',
        properties: {
          tool: {
            type: 'string',
            description: 'Optional: specific tool name to get help for'
          }
        }
      }
    },
    handler: async (args: unknown) => {
      const params = args as Record<string, unknown> | undefined;
      const toolName = params?.tool as string | undefined;
      
      if (toolName) {
        return {
          content: [{
            type: 'text',
            text: `Help for tool: ${toolName}\n\nNote: This is running in fallback mode because the Unreal Engine Python listener is not available. For full functionality, please start Unreal Engine with the UEMCP plugin loaded.`
          }]
        };
      }
      
      return {
        content: [{
          type: 'text',
          text: `UEMCP Server - Fallback Mode\n\nAvailable Tools:\n- help: Get help information\n\n⚠️ Limited Functionality: The server is running in fallback mode because the Unreal Engine Python listener is not available at http://localhost:8765.\n\nTo enable full functionality:\n1. Start Unreal Engine 5.1+ with your project\n2. Install and enable the UEMCP plugin\n3. The server will automatically connect and load 36+ tools for Unreal Engine control`
        }]
      };
    }
  },
  {
    definition: {
      name: 'test_connection',
      description: 'Test connection to the server',
      inputSchema: {
        type: 'object',
        properties: {}
      }
    },
    handler: async () => {
      return {
        content: [{
          type: 'text',
          text: '✓ Server connection successful\n\nNote: Running in fallback mode. Unreal Engine Python listener not available.'
        }]
      };
    }
  }
];

/**
 * Hybrid tool registry that prefers dynamic tools but can fall back to demo tools
 */
export class HybridToolRegistry {
  private dynamicRegistry: DynamicToolRegistry | null = null;
  private isDynamic = false;
  private isFallback = false;

  constructor(private pythonBridge?: PythonBridge) {}

  /**
   * Initialize the registry, preferring dynamic if available
   */
  async initialize(): Promise<void> {
    if (this.pythonBridge) {
      try {
        logger.info('Attempting to load tools dynamically from Python manifest...');
        
        this.dynamicRegistry = new DynamicToolRegistry(this.pythonBridge);
        const success = await this.dynamicRegistry.initialize();
        
        if (success) {
          this.isDynamic = true;
          logger.info('✓ Successfully loaded tools from Python manifest');
          
          const manifest = this.dynamicRegistry.getManifest();
          if (manifest) {
            logger.info(`Loaded ${manifest.totalTools} tools across ${Object.keys(manifest.categories).length} categories`);
          }
          return;
        }
      } catch (error) {
        logger.warn('Failed to load dynamic tools, using fallback tools:', {
        error: error instanceof Error ? error.message : String(error)
      });
      }
    }

    // Fallback to static demo tools instead of throwing error
    this.isFallback = true;
    logger.info('✓ Using fallback tool definitions (Python listener not available)');
    logger.info(`Loaded ${FALLBACK_TOOLS.length} demo tools`);
  }

  /**
   * Get tool definitions for MCP server
   */
  getToolDefinitions(): Array<{ name: string; description: string; inputSchema: unknown }> {
    const tools = this.getAllTools();
    return tools.map(tool => tool.definition);
  }

  /**
   * Get all available tools
   */
  getAllTools(): MCPTool[] {
    if (this.isDynamic && this.dynamicRegistry) {
      // Convert dynamic tools to MCPTool format
      return this.dynamicRegistry.getTools().map(tool => ({
        definition: tool.definition,
        handler: async (args: unknown): Promise<{ content: Array<{ type: string; text: string }> }> => {
          const typedArgs = args as Record<string, unknown> | undefined;
          const response = await tool.execute(typedArgs);
          // Convert ToolResponse to expected format
          return {
            content: response.content.map(item => ({
              type: item.type,
              text: item.text || ''
            }))
          };
        }
      }));
    }
    
    if (this.isFallback) {
      return FALLBACK_TOOLS;
    }
    
    return [];
  }

  /**
   * Get a specific tool by name
   */
  getTool(name: string): MCPTool | undefined {
    if (this.isDynamic && this.dynamicRegistry) {
      const tool = this.dynamicRegistry.getTool(name);
      if (tool) {
        return {
          definition: tool.definition,
          handler: async (args: unknown): Promise<{ content: Array<{ type: string; text: string }> }> => {
            const typedArgs = args as Record<string, unknown> | undefined;
            const response = await tool.execute(typedArgs);
            // Convert ToolResponse to expected format
            return {
              content: response.content.map(item => ({
                type: item.type,
                text: item.text || ''
              }))
            };
          }
        };
      }
    }
    
    if (this.isFallback) {
      return FALLBACK_TOOLS.find(t => t.definition.name === name);
    }
    
    return undefined;
  }

  /**
   * Get tool count
   */
  getToolCount(): number {
    if (this.isDynamic && this.dynamicRegistry) {
      return this.dynamicRegistry.getTools().length;
    }
    if (this.isFallback) {
      return FALLBACK_TOOLS.length;
    }
    return 0;
  }

  /**
   * Get statistics about loaded tools
   */
  getStats(): { total: number; categories: Record<string, number>; mode: string } {
    if (this.isDynamic && this.dynamicRegistry) {
      const manifest = this.dynamicRegistry.getManifest();
      if (manifest) {
        const categoryCounts: Record<string, number> = {};
        for (const [category, tools] of Object.entries(manifest.categories)) {
          categoryCounts[category] = tools.length;
        }
        return {
          total: manifest.totalTools,
          categories: categoryCounts,
          mode: 'dynamic'
        };
      }
    }
    
    if (this.isFallback) {
      return {
        total: FALLBACK_TOOLS.length,
        categories: { 'Demo': FALLBACK_TOOLS.length },
        mode: 'fallback'
      };
    }
    
    return { total: 0, categories: {}, mode: 'none' };
  }

  /**
   * Check if running in dynamic mode
   */
  isDynamicMode(): boolean {
    return this.isDynamic;
  }

  /**
   * Check if running in fallback mode
   */
  isFallbackMode(): boolean {
    return this.isFallback;
  }

  /**
   * Refresh dynamic tools (if in dynamic mode)
   */
  async refresh(): Promise<boolean> {
    if (this.isDynamic && this.dynamicRegistry) {
      return await this.dynamicRegistry.refresh();
    }
    return false;
  }
}
