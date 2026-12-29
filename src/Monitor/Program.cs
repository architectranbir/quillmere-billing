using Quillmere.Monitor;
using Quillmere.Platform;

var builder = Service.Create("monitor", args);
builder.AddDatabase();
await builder.RunJobAsync<Watch>(args);
