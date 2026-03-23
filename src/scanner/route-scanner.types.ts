export type HttpMethod = string;

export interface ParamRecord {
  index: number;
  type: 'body' | 'param' | 'query' | 'headers' | 'ip' | 'host' | 'custom';
  name?: string;
  dataType?: string;
}

export interface RouteRecord {
  id: string;
  method: HttpMethod;
  path: string;
  controllerName: string;
  controllerClass: string;
  moduleName: string;
  handlerName: string;
  host?: string | string[];
  version?: string | number | symbol | Array<string | number | symbol>;
  isFromExternalPackage: boolean;
  packageName?: string;
  sourceFile?: string;
  guards: string[];
  interceptors: string[];
  params: ParamRecord[];
  defaultStatusCode: number;
  swagger?: {
    summary?: string;
    description?: string;
    tags?: string[];
    responses?: Record<number, string>;
  };
  registeredAt: Date;
}
