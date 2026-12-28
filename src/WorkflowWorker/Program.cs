using Microsoft.DurableTask.Client;
using Microsoft.DurableTask.Client.AzureManaged;
using Microsoft.DurableTask.Worker;
using Microsoft.DurableTask.Worker.AzureManaged;
using Quillmere.Platform;
using Quillmere.WorkflowWorker;

var builder = Service.Create("workflow-worker", args);
builder.AddDatabase();
var scheduler = builder.Configuration["Workflow:ConnectionString"] ?? throw new InvalidOperationException("Workflow:ConnectionString is missing.");
builder.Services.AddDurableTaskWorker(w => w
    .AddTasks(t =>
    {
        t.AddOrchestrator<ApprovalWorkflow>();
        t.AddActivity<SaveReminder>();
    })
    .UseDurableTaskScheduler(scheduler));
builder.Services.AddDurableTaskClient(c => c.UseDurableTaskScheduler(scheduler));
builder.Services.AddHostedService<KeepInStep>();
builder.BuildService().Run();
