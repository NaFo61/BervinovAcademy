def dashboard_callback(request, context):
    from school_platform.admin.workspace import build_workspace

    context.update(build_workspace(request))
    return context
