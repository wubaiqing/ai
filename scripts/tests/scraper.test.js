/**
 * scraper.js GraphQL 响应解析 + DOM 解析单元测试
 * 注:GraphQL mock 里保留 tweets_timeline/tweet_results 等字段是因为它们是 X 服务端真实协议字段。
 */

const { parseTimelineResponse, extractPostResult, parseDomPost } = require('../core/crawler/scraper');

// 构造一条贴近 X.com 2026 真实响应结构的动态(name/screen_name 在 core 下)
function makePostFixture(overrides = {}) {
  return {
    __typename: 'Tweet',
    rest_id: '1990000000000000001',
    legacy: {
      full_text: 'OpenAI 发布了新模型,反响热烈 https://t.co/abc',
      created_at: 'Fri Dec 19 08:30:00 +0000 2026',
      favorite_count: 120,
      retweet_count: 30,
      reply_count: 5,
      quote_count: 2,
      retweeted_status_result: overrides.retweeted_status_result,
    },
    views: { count: '45678' },
    core: {
      user_results: {
        result: {
          core: { screen_name: 'openai_watch', name: 'AI 观察员' },
          legacy: {},
        },
      },
    },
    ...overrides,
  };
}

function makeTimelineFixture(results) {
  return {
    data: {
      list: {
        tweets_timeline: {
          timeline: {
            instructions: [
              {
                type: 'TimelineAddEntries',
                entries: results.map((result, i) => ({
                  entryId: `post-${i}`,
                  content: {
                    entryType: 'TimelineTimelineItem',
                    itemContent: { itemType: 'TimelineTweet', tweet_results: { result } },
                  },
                })),
              },
            ],
          },
        },
      },
    },
  };
}

describe('extractPostResult', () => {
  test('提取结构化动态字段(兼容 X 2026 core.name/core.screen_name)', () => {
    const post = extractPostResult(makePostFixture(), 'LIST1');

    expect(post.post_id).toBe('1990000000000000001');
    expect(post.author_handle).toBe('openai_watch');
    expect(post.author_name).toBe('AI 观察员');
    expect(post.url).toBe('https://x.com/openai_watch/status/1990000000000000001');
    expect(post.content).toContain('OpenAI 发布了新模型');
    expect(post.published_at).toBeInstanceOf(Date);
    expect(post.published_at.toISOString()).toBe('2026-12-19T08:30:00.000Z');
    expect(post.metrics).toEqual({ likes: 120, reposts: 30, replies: 5, quotes: 2, views: 45678 });
    expect(post.list_id).toBe('LIST1');
  });

  test('兼容旧版 legacy.screen_name/legacy.name 路径', () => {
    const fixture = makePostFixture({
      core: { user_results: { result: { legacy: { screen_name: 'legacy_u', name: '旧路径用户' } } } },
    });
    const post = extractPostResult(fixture, null);
    expect(post.author_handle).toBe('legacy_u');
    expect(post.author_name).toBe('旧路径用户');
  });

  test('转发解析为原帖内容', () => {
    const original = makePostFixture();
    const repost = makePostFixture({
      rest_id: '1990000000000000002',
      retweeted_status_result: { result: original },
    });

    const post = extractPostResult(repost, null);
    expect(post.post_id).toBe('1990000000000000001');
    expect(post.author_handle).toBe('openai_watch');
  });

  test('TweetWithVisibilityResults 从 tweet 字段取数据', () => {
    const wrapped = {
      __typename: 'TweetWithVisibilityResults',
      tweet: makePostFixture(),
    };
    expect(extractPostResult(wrapped, null).post_id).toBe('1990000000000000001');
  });

  test('墓碑/缺字段返回 null', () => {
    expect(extractPostResult({ __typename: 'TweetTombstone' }, null)).toBeNull();
    expect(extractPostResult(null, null)).toBeNull();
    expect(extractPostResult({ __typename: 'Tweet', rest_id: '1' }, null)).toBeNull();
  });
});

describe('parseDomPost(X 2026 改版后的无 testid DOM)', () => {
  const realLines = [
    'Poonam Soni',
    '@CodeByPoonam',
    '3h',
    'ChatGPT Astra 6.3 can read what you’re writing without even seeing it 🤯',
    '00:57',
    '5',
    '3',
    '17',
  ];
  const nowMs = new Date('2026-12-19T09:00:00Z').getTime();

  test('解析 post_id/作者/正文/指标', () => {
    const post = parseDomPost({ href: '/CodeByPoonam/status/2134277342025699787', lines: realLines }, nowMs);

    expect(post.post_id).toBe('2134277342025699787');
    expect(post.author_handle).toBe('CodeByPoonam');
    expect(post.author_name).toBe('Poonam Soni');
    expect(post.url).toBe('https://x.com/CodeByPoonam/status/2134277342025699787');
    expect(post.content).toBe('ChatGPT Astra 6.3 can read what you’re writing without even seeing it 🤯');
    expect(post.metrics).toEqual({ replies: 5, reposts: 3, likes: 17 });
  });

  test('相对时间换算为近似发布时间(3h 前)', () => {
    const post = parseDomPost({ href: '/CodeByPoonam/status/999', lines: realLines }, nowMs);
    expect(post.published_at.toISOString()).toBe('2026-12-19T06:00:00.000Z');
  });

  test('中文相对时间("2小时")也能换算', () => {
    const lines = ['张三', '@zhangsan', '2小时', '中文动态内容'];
    const post = parseDomPost({ href: '/zhangsan/status/2', lines }, nowMs);
    expect(post.published_at.toISOString()).toBe('2026-12-19T07:00:00.000Z');
  });

  test('无法识别的相对时间时 published_at 为 null', () => {
    const lines = ['张三', '@zhangsan', '置顶', '中文动态内容'];
    const post = parseDomPost({ href: '/zhangsan/status/3', lines }, nowMs);
    expect(post.published_at).toBeNull();
    expect(post.content).toBe('中文动态内容');
  });

  test('非状态链接与空正文返回 null', () => {
    expect(parseDomPost({ href: '/i/lists/123', lines: ['x'] }, nowMs)).toBeNull();
    expect(parseDomPost({ href: '/a/status/4', lines: ['A', '@a'] }, nowMs)).toBeNull();
    expect(parseDomPost({ href: null, lines: [] }, nowMs)).toBeNull();
  });
});

describe('parseTimelineResponse', () => {
  test('解析 TimelineAddEntries 指令', () => {
    const posts = parseTimelineResponse(makeTimelineFixture([makePostFixture(), makePostFixture({ rest_id: '1990000000000000009' })]), null);
    expect(posts).toHaveLength(2);
    expect(posts.map((p) => p.post_id)).toContain('1990000000000000001');
  });

  test('解析 TimelineAddToModule 指令', () => {
    const payload = {
      data: {
        list: {
          tweets_timeline: {
            timeline: {
              instructions: [
                {
                  type: 'TimelineAddToModule',
                  moduleItems: [
                    { item: { itemContent: { tweet_results: { result: makePostFixture() } } } },
                  ],
                },
              ],
            },
          },
        },
      },
    };
    expect(parseTimelineResponse(payload, null)).toHaveLength(1);
  });

  test('异常结构返回空数组', () => {
    expect(parseTimelineResponse({}, null)).toEqual([]);
    expect(parseTimelineResponse(null, null)).toEqual([]);
    expect(parseTimelineResponse({ data: { list: {} } }, null)).toEqual([]);
  });

  test('过滤空内容动态', () => {
    const empty = makePostFixture();
    empty.legacy.full_text = '';
    expect(parseTimelineResponse(makeTimelineFixture([empty]), null)).toEqual([]);
  });
});
