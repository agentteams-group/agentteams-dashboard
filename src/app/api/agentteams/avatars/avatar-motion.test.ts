import { expect,it,vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './[kind]/[name]/route';
import { proxyToAgentTeams } from '../proxy-helper';
vi.mock('../proxy-helper',() => ({
  getControllerUrl:()=> 'http://controller',
  proxyToAgentTeams:vi.fn(async()=>new Response('atlas',{headers:{'x-agentteams-avatar-motion':'poses-v2'}}))
}));
const params = {params:Promise.resolve({kind:'agent',name:'lead'})};
it('proxies the Controller atlas even if there is no local portrait',async()=>{
  const req = new NextRequest('http://dashboard.test/api/agentteams/avatars/agent/lead/?motion=poses-v2',
    {headers:{'x-agentteams-user':'alice'}});
  const response=await GET(req,params);
  expect(proxyToAgentTeams).toHaveBeenCalledWith(req,'http://controller','/api/v1/avatars/agent/lead?motion=poses-v2',
    expect.objectContaining({stream:true,passthroughHeaders:expect.arrayContaining(['x-agentteams-avatar-motion'])}));
  expect(await response.text()).toBe('atlas');
});
