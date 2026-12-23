use std::time::Duration;

fn main() {
    let url = "postgres://winuser:winpass123@172.16.7.127:5432/ai_skills_test";

    println!("Testing PostgreSQL connection...");
    println!("URL: {}", url);

    // 解析 URL
    let parsed = url::Url::parse(url).unwrap();
    println!("Host: {}", parsed.host_str().unwrap());
    println!("Port: {}", parsed.port().unwrap());
    println!("User: {}", parsed.username());
    println!("DB: {}", parsed.path().trim_start_matches('/'));

    // 构建 tokio_postgres 配置
    let mut config = tokio_postgres::Config::new();
    config.host(parsed.host_str().unwrap());
    config.port(parsed.port().unwrap());
    config.user(parsed.username());
    config.password(parsed.password().unwrap_or(""));
    config.dbname(parsed.path().trim_start_matches('/'));

    println!("\nConfig built successfully");

    // 尝试连接
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        println!("Attempting to connect with NoTls...");
        match tokio::time::timeout(
            Duration::from_secs(5),
            config.connect(tokio_postgres::NoTls)
        ).await {
            Ok(Ok((client, connection))) => {
                println!("SUCCESS: Connected to PostgreSQL!");
                // 简单查询测试
                let stmt = client.prepare("SELECT 1").await.unwrap();
                let rows = client.query(&stmt, &[]).await.unwrap();
                println!("Query result: {}", rows[0].get::<i32, _>(0));

                // 保持连接任务运行
                tokio::spawn(async move {
                    connection.await.ok();
                });
            }
            Ok(Err(e)) => {
                println!("FAILED: Connection error: {}", e);
            }
            Err(_) => {
                println!("FAILED: Connection timeout after 5 seconds");
            }
        }
    });
}