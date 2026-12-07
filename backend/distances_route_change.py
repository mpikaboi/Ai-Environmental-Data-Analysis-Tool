# In backend/data_routes.py, find the /distances route (the function named `distances`).
# Inside it, find the line that starts with:
#     return {"sheet": name, **data_engine.borehole_distances(
# and replace that whole line with:

        return {"sheet": name, **data_engine.borehole_distances(frame, body.id_column, body.x_column, body.y_column, body.kind)}

# Keep the surrounding `try:` and `except ValueError` lines exactly as they are.
# The `nearest_only` field in DistanceRequest is now unused and can stay; it does no harm.
